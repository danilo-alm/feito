import { expect, type Locator, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const title = "Medir a parede";

test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

/** Detalhe de uma tarefa com subtarefas suficientes para o conteúdo rolar mesmo com a folha cheia. */
async function openSheet(page: Page, steps = 10, pointer: "tap" | "click" = "tap") {
  let workspace = newPortugueseWorkspace();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: workspace.preferences.timezone }).format(new Date());
  const parent = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title, dueDate: today } });
  expect(parent.status).toBeLessThan(400);
  workspace = parent.workspace;
  const parentId = workspace.tasks[0].id;
  for (let index = 1; index <= steps; index++) {
    const child = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title: `Etapa ${index}`, parentId } });
    expect(child.status).toBeLessThan(400);
    workspace = child.workspace;
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");
  await page.locator(".task").filter({ hasText: title }).locator(".t-title")[pointer]();
  const sheet = page.getByRole("dialog", { name: title, exact: true });
  await expect(sheet.getByRole("button", { name: "Expandir painel" })).toBeVisible();
  return sheet;
}

/** Arraste vertical com eventos de toque reais (CDP), a partir do centro do elemento. */
async function swipe(page: Page, from: Locator, dy: number) {
  const box = (await from.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const point = (offset: number) => [{ x, y: y + offset, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point((dy * step) / 10) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

const scrollTop = (sheet: Locator) => sheet.evaluate((node) => node.scrollTop);

for (const expanded of [false, true]) {
  test(`puxar o conteúdo no topo fecha a folha ${expanded ? "cheia" : "pela metade"} em um gesto`, async ({ page }) => {
    const sheet = await openSheet(page);
    if (expanded) {
      await sheet.getByRole("button", { name: "Expandir painel" }).tap();
      await expect(sheet).toHaveClass(/\bfull\b/);
    }
    await swipe(page, sheet.locator(".md-origin"), 140);
    await expect(sheet).toBeHidden();
  });
}

/** Abre a folha cheia e deixa o conteúdo rolado. */
async function openScrolledSheet(page: Page) {
  const sheet = await openSheet(page);
  await sheet.getByRole("button", { name: "Expandir painel" }).tap();
  await expect(sheet).toHaveClass(/\bfull\b/);
  await sheet.evaluate((node) => { node.scrollTop = 120; });
  expect(await scrollTop(sheet)).toBeGreaterThan(100);
  return sheet;
}

test("com o conteúdo rolado, puxar para baixo só rola", async ({ page }) => {
  const sheet = await openScrolledSheet(page);
  await swipe(page, sheet.getByText("Etapa 5", { exact: true }), 60);
  await expect.poll(() => scrollTop(sheet)).toBeLessThan(100);
  await expect(sheet).toHaveClass(/\bfull\b/);
});

test("com o conteúdo rolado, arrastar a alça para baixo fecha a folha cheia em um gesto", async ({ page }) => {
  const sheet = await openScrolledSheet(page);
  await swipe(page, sheet.getByRole("button", { name: "Reduzir painel" }), 200);
  await expect(sheet).toBeHidden();
});

test("tocar na alça continua alternando os tamanhos da folha", async ({ page }) => {
  const sheet = await openScrolledSheet(page);
  await sheet.getByRole("button", { name: "Reduzir painel" }).tap();
  await expect(sheet.getByRole("button", { name: "Expandir painel" })).toBeVisible();
  await expect.poll(() => scrollTop(sheet)).toBe(0);
  await expect(sheet).not.toHaveClass(/\bfull\b/);
});

test("o campo de comentário fica centralizado na barra ao pé da folha", async ({ page }) => {
  const sheet = await openSheet(page);
  const field = sheet.getByRole("textbox", { name: "Comentar", exact: true });
  const offsets = () => field.evaluate((node) => {
    const bar = node.parentElement!.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return { top: box.top - bar.top, bottom: bar.bottom - box.bottom };
  });

  const empty = await offsets();
  expect(empty.top).toBe(empty.bottom);

  await field.fill("Anotado");
  const send = await sheet.getByRole("button", { name: "Enviar comentário" }).boundingBox();
  const filled = await field.boundingBox();
  expect(filled!.y + filled!.height / 2).toBe(send!.y + send!.height / 2);
  expect(await offsets()).toEqual(empty);
});

test("o toque gira a roleta sem arrastar a folha da tarefa", async ({ page }) => {
  const sheet = await openSheet(page);
  await sheet.getByRole("button", { name: "Adicionar horário", exact: true }).tap();
  const date = page.getByRole("dialog", { name: "Data", exact: true });
  await date.getByRole("button", { name: "Hora", exact: true }).tap();
  // No celular com toque, o horário abre como folha presa à base da tela.
  const picker = page.getByRole("dialog", { name: "Hora", exact: true });
  await expect(picker).toHaveClass(/\bpop-sheet\b/);
  await expect.poll(async () => {
    const box = (await picker.boundingBox())!;
    return [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)];
  }).toEqual([0, 390, 700]);
  const hours = page.getByRole("spinbutton", { name: "Hora", exact: true });
  const minutes = page.getByRole("spinbutton", { name: "Minuto", exact: true });
  const before = await hours.getAttribute("aria-valuetext");

  await hours.evaluate((node) => {
    node.addEventListener("scrollend", () => { node.setAttribute("data-scroll-ended", ""); }, { once: true });
  });
  await swipe(page, hours, -65);
  await expect(hours).toHaveAttribute("data-scroll-ended", "");
  await expect(hours).not.toHaveAttribute("aria-valuetext", before!);
  await expect(hours).toHaveAttribute("aria-valuetext", /^\d{2}$/);
  await expect(sheet.getByRole("button", { name: "Expandir painel" })).toBeVisible();
  await minutes.press("Home");
  await expect(minutes).toHaveAttribute("aria-valuetext", "00");
  const hour = await hours.getAttribute("aria-valuetext");
  await picker.getByRole("button", { name: "Salvar", exact: true }).tap();

  await expect(date.getByRole("button", { name: `Hora: ${hour}:00`, exact: true })).toBeVisible();
  await date.getByRole("button", { name: "Remover horário", exact: true }).tap();
  await expect(date.getByRole("button", { name: "Hora", exact: true })).toBeVisible();
});

/** No celular com toque, o seletor abre como folha presa à base da tela, na largura toda. */
async function expectBottomSheet(page: Page, name: string) {
  const picker = page.getByRole("dialog", { name, exact: true });
  await expect(picker).toHaveClass(/\bpop-sheet\b/);
  await expect.poll(async () => {
    const box = (await picker.boundingBox())!;
    return [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)];
  }).toEqual([0, 390, 700]);
  return picker;
}

test("data, prioridade, repetição e etiquetas abrem como folhas presas à base", async ({ page }) => {
  // Sem subtarefas, para a repetição ficar disponível.
  const sheet = await openSheet(page, 0);

  await sheet.getByRole("button", { name: "Prioridade: Sem prioridade", exact: true }).tap();
  const priority = await expectBottomSheet(page, "Prioridade");
  await priority.getByRole("option", { name: "P1 · Prioridade 1" }).tap();
  await expect(priority).toBeHidden();
  await expect(sheet.getByRole("button", { name: "Prioridade: Prioridade 1", exact: true })).toBeVisible();

  await sheet.getByRole("button", { name: "Repetir: definir repetição", exact: true }).tap();
  const schedule = await expectBottomSheet(page, "Data");
  await schedule.getByRole("button", { name: "Repetir", exact: true }).tap();
  const repeat = await expectBottomSheet(page, "Repetir");
  const weekly = repeat.getByRole("option", { name: /^Toda semana/ });
  await weekly.tap();
  await expect(repeat).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(schedule).toBeHidden();

  await sheet.getByRole("button", { name: "Etiquetas: adicionar etiqueta", exact: true }).tap();
  const labels = await expectBottomSheet(page, "Etiquetas");
  // O teclado não abre sozinho: o foco fica no painel até a pessoa tocar na busca.
  await expect(labels.getByRole("textbox", { name: "Buscar ou criar etiqueta" })).not.toBeFocused();
  await labels.getByRole("textbox", { name: "Buscar ou criar etiqueta" }).fill("casa");
  await labels.getByRole("button", { name: "Criar “casa”" }).tap();
  // Várias etiquetas podem ser marcadas: a folha só fecha no botão de concluir, que conta as escolhidas.
  await expect(labels.getByRole("option", { name: "casa" })).toHaveAttribute("aria-selected", "true");
  await labels.getByRole("button", { name: "Concluir · 1 etiqueta", exact: true }).tap();
  await expect(labels).toBeHidden();
  await expect(sheet.getByRole("button", { name: "Etiquetas: casa", exact: true })).toBeVisible();

  await sheet.getByRole("button", { name: "Hoje", exact: true }).tap();
  const date = await expectBottomSheet(page, "Data");
  // Tarefa que repete não pode ficar sem data.
  await expect(date.getByRole("button", { name: "Sem vencimento" })).toHaveCount(0);
  await date.getByRole("button", { name: /^Amanhã/ }).tap();
  await date.getByRole("button", { name: "Salvar", exact: true }).tap();
  await expect(date).toBeHidden();
  await expect(sheet.getByRole("button", { name: "Amanhã", exact: true })).toBeVisible();
});

test("expande o seletor por cima do detalhe e só aplica a data ao salvar", async ({ page }) => {
  const detail = await openSheet(page, 0);
  await detail.getByRole("button", { name: "Hoje", exact: true }).tap();

  const picker = page.getByRole("dialog", { name: "Data", exact: true });
  await expect(picker.getByLabel("Digite um vencimento")).not.toBeFocused();
  for (const name of [/^Hoje/, /^Amanhã/, /^Este fim de semana/, /^Próxima semana/, /^Sem vencimento/]) {
    await expect(picker.getByRole("button", { name })).toBeVisible();
  }
  await expect(picker.getByRole("button", { name: "Hora", exact: true })).toBeVisible();
  await expect(picker.getByRole("button", { name: "Repetir", exact: true })).toBeVisible();

  const save = picker.getByRole("button", { name: "Salvar", exact: true });
  await expect(save).toBeDisabled();
  await expect.poll(async () => Math.round((await picker.boundingBox())!.height / 700 * 100)).toBe(68);
  const time = picker.getByRole("button", { name: "Hora", exact: true });
  const repeat = picker.getByRole("button", { name: "Repetir", exact: true });
  const bottom = async () => {
    const [hourBox, repeatBox] = await Promise.all([time.boundingBox(), repeat.boundingBox()]);
    return [hourBox?.y, repeatBox?.y];
  };
  await expect(time).toBeInViewport();
  await expect(repeat).toBeInViewport();
  const footerBeforeScroll = await bottom();

  const scroller = picker.locator(".date-sheet-body");
  await swipe(page, scroller, -260);
  await expect.poll(() => scrollTop(scroller)).toBeGreaterThan(100);
  const tomorrow = picker.getByRole("button", { name: /^Amanhã/ });
  await expect(tomorrow).toHaveCount(1);
  await expect(tomorrow).not.toBeInViewport();
  await expect(time).toBeInViewport();
  await expect(repeat).toBeInViewport();
  expect(await bottom()).toEqual(footerBeforeScroll);
  await expect.poll(async () => Math.round((await picker.boundingBox())!.height / 700 * 100)).toBe(68);

  await swipe(page, picker.getByRole("button", { name: "Expandir painel" }), -105);
  await expect(picker.getByRole("button", { name: "Reduzir painel" })).toBeVisible();
  await expect.poll(async () => (await picker.boundingBox())!.height).toBeGreaterThan(670);
  await expect.poll(() => scrollTop(scroller)).toBeGreaterThan(100);

  // Um toque durante a inércia do arraste só para a rolagem; o dia é tocado com a folha parada.
  await expect.poll(async () => {
    const before = [await scrollTop(scroller), (await picker.boundingBox())!.height];
    await page.waitForTimeout(150);
    return before[0] === await scrollTop(scroller) && before[1] === (await picker.boundingBox())!.height;
  }).toBe(true);
  const today = picker.locator('button[aria-current="date"]');
  const next = today.locator("xpath=following::button[contains(@class, 'cal-day')][1]");
  await next.tap();
  await expect(save).toBeEnabled();
  await expect(picker).toBeVisible();
  await save.tap();
  await expect(picker).toBeHidden();
  await expect(detail.getByRole("button", { name: "Amanhã", exact: true })).toBeVisible();
});


test("os controles do detalhe ficam acima do conteúdo rolado e continuam disponíveis na edição", async ({ page }) => {
  const detail = await openSheet(page);
  const close = detail.getByRole("button", { name: "Fechar (Esc)" });
  const actions = detail.getByRole("button", { name: "Ações da tarefa" });
  await detail.getByRole("button", { name: "Expandir painel" }).tap();
  await expect(detail).toHaveClass(/\bfull\b/);

  const closeTop = (await close.boundingBox())!.y;
  const actionsTop = (await actions.boundingBox())!.y;
  await detail.evaluate((node) => { node.scrollTop = 220; });
  await expect.poll(() => scrollTop(detail)).toBeGreaterThan(80);
  await expect.poll(async () => (await close.boundingBox())!.y).toBeCloseTo(closeTop, 0);
  await expect.poll(async () => (await actions.boundingBox())!.y).toBeCloseTo(actionsTop, 0);
  await expect(detail.getByRole("button", { name: "Reduzir painel" })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".dialog-wrap > .scrim")).toHaveCSS("backdrop-filter", "none");

  await actions.tap();
  await expect(page.getByRole("menu", { name: "Ações da tarefa" })).toBeVisible();
  await page.keyboard.press("Escape");
  await detail.evaluate((node) => { node.scrollTop = 0; });

  const title = detail.getByRole("textbox", { name: "Título", exact: true });
  const description = detail.getByRole("textbox", { name: "Descrição", exact: true });
  await title.tap();
  await expect(detail.getByRole("heading", { name: "Editar tarefa" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Hoje", exact: true })).toBeHidden();
  await expect(detail.getByRole("heading", { name: "Subtarefas" })).toBeHidden();
  await expect(close).toBeInViewport();
  await expect(actions).toBeInViewport();
  await title.fill("Medir a janela");
  await description.fill("Anotar a largura.");
  await detail.getByRole("button", { name: "Salvar alterações" }).tap();
  const renamed = page.getByRole("dialog", { name: "Medir a janela", exact: true });
  await expect(renamed.getByRole("heading", { name: "Editar tarefa" })).toBeHidden();
  await expect(renamed.getByRole("textbox", { name: "Título", exact: true })).toHaveValue("Medir a janela");
  const preview = renamed.getByRole("region", { name: "Descrição", exact: true });
  await expect(preview).toHaveText("Anotar a largura.");
  await expect(renamed.getByRole("heading", { name: "Subtarefas" })).toBeVisible();

  await preview.tap();
  await expect(renamed.getByRole("textbox", { name: "Descrição", exact: true })).toBeFocused();
  await expect(renamed.getByRole("heading", { name: "Editar tarefa" })).toBeVisible();
  await renamed.getByRole("button", { name: "Fechar (Esc)" }).tap();
  await expect(renamed.getByRole("heading", { name: "Editar tarefa" })).toBeHidden();
  await expect(renamed).toBeVisible();
});

test.describe("janela estreita com mouse", () => {
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: false, isMobile: false });

  // No app desktop, sem tela de toque, a janela estreita também usa as folhas.
  test("os seletores também abrem como folha", async ({ page }) => {
    const sheet = await openSheet(page, 0, "click");
    await sheet.getByRole("button", { name: "Prioridade: Sem prioridade", exact: true }).click();
    await expectBottomSheet(page, "Prioridade");
    await page.keyboard.press("Escape");
    await sheet.getByRole("button", { name: "Etiquetas: adicionar etiqueta", exact: true }).click();
    const labels = await expectBottomSheet(page, "Etiquetas");
    // Sem teclado na tela, a busca recebe o foco ao abrir.
    await expect(labels.getByRole("textbox", { name: "Buscar ou criar etiqueta" })).toBeFocused();
  });
});
