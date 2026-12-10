import type { Page } from "@playwright/test";
import { addDays } from "@feito/ui/client/dates";
import { expect, projectState, row, seedProject, test } from "./fixtures";

/** Toque prolongado e arraste com eventos de toque reais (CDP). */
async function longPressDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, hold = 550) {
  const cdp = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(from.x, from.y) });
  await page.waitForTimeout(hold);
  const steps = 14;
  for (let index = 1; index <= steps; index++) {
    const x = from.x + ((to.x - from.x) * index) / steps;
    const y = from.y + ((to.y - from.y) * index) / steps;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(x, y) });
    await page.waitForTimeout(16);
  }
  return async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  };
}

/** Toque prolongado sem mover, com eventos de toque reais (CDP). */
async function longPress(page: Page, title: string) {
  const box = (await row(page, title).locator(".t-title").boundingBox())!;
  const release = await longPressDrag(page, { x: box.x + 20, y: box.y + box.height / 2 }, { x: box.x + 20, y: box.y + box.height / 2 });
  await release();
}

test.describe("celular", () => {
  test.skip(({ isMobile }) => !isMobile, "Somente no perfil de celular");

  test("pressionar e segurar arrasta; deslizar rápido só rola", async ({ page, api }) => {
    const seed = await seedProject(api, `Toque ${Date.now()}`);
    await page.goto(`/projects/${seed.id}`);
    const before = (await projectState(api, seed.id)).order(seed.sections.Planejar);

    // Movimento antes do tempo de ativação não arrasta.
    const quick = await row(page, "Listar móveis para doação").boundingBox();
    const release = await longPressDrag(page, { x: quick!.x + 150, y: quick!.y + quick!.height / 2 }, { x: quick!.x + 150, y: quick!.y - 120 }, 60);
    await release();
    await page.waitForTimeout(1500); // a inércia do deslize termina antes do próximo gesto
    expect((await projectState(api, seed.id)).order(seed.sections.Planejar)).toEqual(before);

    const source = await row(page, "Listar móveis para doação").boundingBox();
    const target = await row(page, "Definir orçamento da reforma").boundingBox();
    const drop = await longPressDrag(page, { x: source!.x + 150, y: source!.y + source!.height / 2 }, { x: target!.x + 150, y: target!.y + 6 });
    await expect(page.locator(".drop-gap[data-open] .ins")).toBeVisible();
    await drop();
    await expect.poll(async () => (await projectState(api, seed.id)).order(seed.sections.Planejar))
      .toEqual(["Listar móveis para doação", "Definir orçamento da reforma", "Escolher a cor da pintura do quarto"]);
  });

  test("a barra do topo fica presa ao rolar em todas as telas", async ({ page, api }) => {
    const seed = await seedProject(api, `Barra ${Date.now()}`);
    await page.setViewportSize({ width: 390, height: 420 });
    const bar = page.locator(".m-top");
    const pinned = async (path: string) => {
      await page.goto(path);
      await expect(bar).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        scrollTo(0, document.documentElement.scrollHeight);
        return scrollY;
      }), path).toBeGreaterThan(60);
      expect((await bar.boundingBox())!.y, path).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true);
    };
    for (const path of ["/upcoming", "/browse", "/settings#aparencia"]) await pinned(path);
    for (const layout of ["list", "calendar"]) {
      await api("PATCH", `/projects/${seed.id}/view`, { layout });
      await pinned(`/projects/${seed.id}`);
    }

    // Escolher um dia em Em breve deixa o título do dia abaixo da barra.
    const { referenceDate } = await api<{ referenceDate: string }>("GET", "/views/today");
    const date = addDays(referenceDate, 2);
    for (const title of ["Revisar medidas", "Comprar materiais", "Organizar ferramentas", "Começar a pintura"]) {
      await api("POST", "/tasks", { title, dueDate: date });
    }
    await page.goto("/upcoming");
    const day = page.locator(`#day-${date}`);
    await expect(day.getByRole("region")).toBeVisible();
    await page.getByRole("group", { name: "Dias da semana" }).getByRole("button").nth(1).click();
    await expect.poll(async () => Math.round((await day.boundingBox())!.y)).toBeLessThan(120);
    expect((await day.boundingBox())!.y).toBeGreaterThanOrEqual((await bar.boundingBox())!.height - 1);
  });

  test("tocar e segurar abre o menu da tarefa, sem o botão ⋯ na tela", async ({ page, api }) => {
    const seed = await seedProject(api, `Menu ${Date.now()}`);
    const title = "Listar móveis para doação";
    const before = (await projectState(api, seed.id)).order(seed.sections.Planejar);
    await page.goto(`/projects/${seed.id}`);
    const menuButton = row(page, title).getByRole("button", { name: `Ações de “${title}”` });
    await expect(menuButton).toHaveCount(1);
    expect((await menuButton.boundingBox())!.width).toBeLessThanOrEqual(1);

    // Na Lista, a linha é arrastável: segurar e soltar sem mover abre o menu e não muda nada.
    await longPress(page, title);
    const sheet = page.getByRole("dialog", { name: title, exact: true });
    await expect(sheet.getByRole("menuitem", { name: "Editar" })).toBeVisible();
    await sheet.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(sheet).toBeHidden();
    expect((await projectState(api, seed.id)).order(seed.sections.Planejar)).toEqual(before);

    // Um toque rápido continua abrindo o detalhe da tarefa.
    await row(page, title).locator(".t-title").tap();
    const detail = page.getByRole("dialog", { name: title, exact: true });
    await expect(detail.getByRole("textbox", { name: "Título" })).toBeVisible();
    await expect(detail.getByRole("menuitem")).toHaveCount(0);

    // Numa lista sem arraste (busca), o toque prolongado também abre o menu.
    const unique = `Segurar na busca ${Date.now()}`;
    await api("POST", "/tasks", { projectId: seed.id, title: unique });
    await page.goto("/search");
    await page.getByRole("searchbox").fill(unique);
    await longPress(page, unique);
    await expect(page.getByRole("dialog", { name: unique, exact: true }).getByRole("menuitem", { name: "Editar" })).toBeVisible();
  });

  test("navega pela aba Navegar até o projeto e troca a visualização", async ({ page, api }) => {
    const name = `Navegar ${Date.now()}`;
    const seed = await seedProject(api, name);
    await page.goto("/today");
    const tabs = page.getByRole("navigation", { name: "Navegação" });
    await expect(tabs.getByRole("link")).toHaveText(["Entrada", "Hoje", "Em breve", "Navegar"]);
    await tabs.getByRole("link", { name: "Navegar" }).click();
    await page.waitForURL("**/browse");
    await expect(page.getByRole("button", { name: "Abrir navegação" })).toHaveCount(0);
    const projects = page.getByRole("list", { name: "Meus projetos" });
    await expect(projects).toBeVisible();
    await projects.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await page.waitForURL(`**/projects/${seed.id}`);
    await expect(tabs.getByRole("link", { name: "Navegar" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: /Mostrar: Lista/ }).click();
    const sheet = page.getByRole("dialog", { name: "Visualização" });
    await expect(sheet.getByRole("radio", { name: "Lista" })).toBeChecked();
    await sheet.getByRole("radio", { name: "Painel" }).click();
    await sheet.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(page.getByRole("tablist", { name: "Colunas" })).toBeVisible();
    await page.getByRole("tab", { name: /^Comprar ·/ }).click();
    await expect(row(page, "Kit de ferramentas")).toBeInViewport({ ratio: 0.9 });
    await expect(page.getByRole("heading", { name, level: 1 })).toBeInViewport();
    await expect(page.locator(".add-sec-m")).toHaveCount(0);
    await page.getByRole("button", { name: /Mostrar: Painel/ }).click();
    await sheet.getByRole("radio", { name: "Lista" }).click();
    await sheet.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(page.locator(".add-sec-m")).toBeVisible();
    await page.getByRole("button", { name: "Voltar" }).click();
    await page.waitForURL("**/browse");
    await page.getByRole("button", { name: "Buscar", exact: true }).tap();
    const searchPanel = page.getByRole("dialog", { name: "Buscar" });
    await expect(searchPanel.getByRole("option", { name: "Adicionar tarefa" })).toBeInViewport();
    await expect(searchPanel.getByRole("combobox")).not.toBeFocused();
    await expect(page).toHaveURL(/\/browse$/);
    await searchPanel.getByRole("button", { name: "Fechar (Esc)" }).tap();
    await expect(searchPanel).toBeHidden();
  });

  test("escolher a data não abre o teclado: o campo só recebe foco ao ser tocado", async ({ page, api }) => {
    const seed = await seedProject(api, `Data ${Date.now()}`);
    const title = "Medir a parede da sala";
    await page.goto(`/projects/${seed.id}`);
    const picker = page.locator(".popover .due-pop");
    const input = picker.getByLabel("Digite um vencimento");
    const expectNoKeyboard = async () => {
      await expect(picker).toBeFocused();
      await expect(input).not.toBeFocused();
    };

    // Pelo menu da tarefa, aberto com toque prolongado.
    await longPress(page, title);
    await page.getByRole("menuitemradio", { name: "Escolher data…" }).tap();
    await expectNoKeyboard();
    await input.tap();
    await expect(input).toBeFocused();

    // Pelo detalhe da tarefa.
    await page.goto(`/projects/${seed.id}`);
    await row(page, title).locator(".t-title").tap();
    await page.getByRole("dialog", { name: title, exact: true }).getByRole("button", { name: "Adicionar data" }).tap();
    await expectNoKeyboard();

    // No intervalo da busca, onde o seletor substitui o conteúdo de um popover já aberto.
    await page.goto("/search");
    await page.getByRole("button", { name: /^Data/ }).tap();
    await page.getByRole("button", { name: /^Data inicial/ }).tap();
    await expectNoKeyboard();
  });
});
