import { expect, type Locator, type Page } from "@playwright/test";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import type { ProjectPage } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Data civil no fuso padrão do espaço, deslocada em dias. */
function civil(offset: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio" }).format(new Date());
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const SECTIONS = ["Comprar", "Resolver", "Depois", "Algum dia"];
const many = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix} ${String(index + 1).padStart(2, "0")}`);

async function openApp(page: Page, build: (write: (path: string, body: object, method?: "POST" | "PATCH") => Promise<{ id: string }>) => Promise<string>) {
  let workspace = newPortugueseWorkspace();
  const write = async (path: string, body: object, method: "POST" | "PATCH" = "POST") => {
    const result = await handleLocal(workspace, { method, path, body });
    expect(result.status, `${method} ${path}`).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const path = await build(write);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(path);
}

/** Painel de um projeto com duas colunas mais altas que a janela e outras que passam da largura. */
function openProject(page: Page, layout: "board" | "list" = "board") {
  return openApp(page, async (write) => {
    const project = await write("/projects", { name: "Reforma" });
    for (const [index, name] of SECTIONS.entries()) {
      const section = await write(`/projects/${project.id}/sections`, { name });
      const titles = index < 2 ? many(name, 30) : [`${name} 01`];
      for (const title of titles) await write("/tasks", { title, projectId: project.id, sectionId: section.id });
    }
    await write(`/projects/${project.id}/view`, { layout }, "PATCH");
    return `/#/projects/${project.id}`;
  });
}

async function savedWorkspace(page: Page) {
  return page.evaluate(async () => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const meta = await internals.invoke("read_meta") as { generation: number; epoch: string; spaceId: string };
    return internals.invoke("read_layer", { selection: { spaceId: meta.spaceId, generation: meta.generation, epoch: meta.epoch }, layer: "working" }) as Promise<Workspace>;
  });
}

/** Títulos das tarefas ativas de uma seção, na ordem salva. */
async function sectionTasks(page: Page, name: string) {
  const workspace = await savedWorkspace(page);
  const section = workspace.sections.find((item) => item.data.name === name)!;
  const result = await handleLocal(workspace, { method: "GET", path: `/projects/${section.projectId}` });
  const project = result.body as ProjectPage;
  const titles = new Map(project.tasks.map((task) => [task.id, task]));
  return project.groups.find((group) => group.sectionId === section.id)!.rootIds
    .map((id) => titles.get(id)!).filter((task) => task.status === "active").map((task) => task.title);
}

const column = (page: Page, name: string) => page.getByRole("region", { name: `Coluna ${name}` });
const body = (target: Locator) => target.locator(".col-body");
const card = (page: Page, title: string) => page.locator(".card[data-task-id]").filter({ hasText: title });
const scrollTop = (target: Locator) => target.evaluate((element) => Math.round(element.scrollTop));
const overflow = (target: Locator) => target.evaluate((element) => element.scrollHeight - element.clientHeight);
const pageOverflow = (page: Page) => page.evaluate(() => {
  const content = document.querySelector(".project-content")!;
  const root = document.scrollingElement!;
  return { content: content.scrollHeight - content.clientHeight, document: root.scrollHeight - root.clientHeight };
});

/** O item aparece inteiro dentro da área rolável da coluna. */
async function expectInColumn(item: Locator) {
  await expect.poll(() => item.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const box = element.closest(".col-body")!.getBoundingClientRect();
    return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
  })).toBe(true);
}

async function center(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`o Painel do projeto rola coluna por coluna, com o cabeçalho parado (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await openProject(page);
    const first = column(page, "Comprar");
    const second = column(page, "Resolver");
    await expect(card(page, "Comprar 01")).toBeVisible();

    expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
    expect(await overflow(body(first))).toBeGreaterThan(500);
    const header = (await first.locator(".col-h").boundingBox())!;
    await body(first).hover();
    await page.mouse.wheel(0, 600);
    await expect.poll(() => scrollTop(body(first))).toBe(600);
    expect(await scrollTop(body(second))).toBe(0);
    expect(await first.locator(".col-h").boundingBox()).toEqual(header);
    expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
    // O título do projeto continua na tela: o compacto da faixa não aparece.
    await expect(page.getByRole("heading", { name: "Reforma", level: 1 })).toBeInViewport();
    await expect(page.locator(".tb .compact-title")).toHaveAttribute("aria-hidden", "true");
    await page.screenshot({ path: test.info().outputPath(`painel-${colorScheme}.png`) });

    // A rolagem entre colunas continua horizontal.
    const board = page.locator(".board");
    await first.locator(".col-h").hover();
    await page.mouse.wheel(500, 0);
    await expect.poll(() => board.evaluate((element) => element.scrollLeft)).toBeGreaterThan(100);
    expect(await scrollTop(body(first))).toBe(600);
  });
}

test("as setas das bordas mostram e percorrem as colunas fora da tela", async ({ page }) => {
  await openProject(page);
  const board = page.locator(".board");
  const previous = page.getByRole("button", { name: "Colunas anteriores" });
  const next = page.getByRole("button", { name: "Próximas colunas" });
  const shown = (arrow: Locator) => arrow.evaluate((element) => element.hasAttribute("data-show") && !element.hasAttribute("inert")
    && getComputedStyle(element).opacity === "1");
  const scrollLeft = () => board.evaluate((element) => Math.round(element.scrollLeft));
  const left = async (name: string) => Math.round((await column(page, name).boundingBox())!.x - (await board.boundingBox())!.x);
  await expect(card(page, "Comprar 01")).toBeVisible();

  // No começo, só a seta do fim: a do começo nem recebe foco.
  await expect.poll(() => shown(next)).toBe(true);
  expect(await shown(previous)).toBe(false);
  await expect(previous).toHaveAttribute("inert", "");
  await expect(board).toHaveAttribute("data-more-end", "true");
  await expect(board).not.toHaveAttribute("data-more-start", /.*/);
  await page.screenshot({ path: test.info().outputPath("setas-inicio.png") });

  // Cada clique alinha a próxima coluna com a margem do painel.
  const margin = await left("Comprar");
  await next.click();
  await expect.poll(() => left("Resolver")).toBe(margin);
  await expect.poll(() => shown(previous)).toBe(true);
  await expect(board).toHaveAttribute("data-more-start", "true");
  await page.screenshot({ path: test.info().outputPath("setas-meio.png") });

  // Pelo teclado, a seta que some no fim passa o foco para a outra.
  await next.focus();
  for (let index = 0; index < 6 && await shown(next); index++) await page.keyboard.press("Enter");
  expect(await shown(next)).toBe(false);
  await expect(previous).toBeFocused();
  await expect(board).not.toHaveAttribute("data-more-end", /.*/);

  await previous.click();
  await expect.poll(() => shown(next)).toBe(true);
  await board.evaluate((element) => { element.scrollLeft = 0; });
  await expect.poll(() => shown(previous)).toBe(false);
  expect(await scrollLeft()).toBe(0);
});

test("a posição da coluna se mantém ao abrir o detalhe, concluir e usar o menu", async ({ page }) => {
  await openProject(page);
  const area = body(column(page, "Comprar"));
  await area.evaluate((element) => { element.scrollTop = 600; });

  await card(page, "Comprar 12").locator(".t-title").click();
  const detail = page.getByRole("dialog", { name: "Comprar 12", exact: true });
  await expect(detail).toBeVisible();
  await detail.getByRole("button", { name: "Fechar (Esc)" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await scrollTop(area)).toBe(600);

  await card(page, "Comprar 13").getByRole("button", { name: /^Concluir “Comprar 13”/ }).click();
  await expect.poll(async () => await sectionTasks(page, "Comprar")).not.toContain("Comprar 13");
  await expect(card(page, "Comprar 13")).toHaveCount(0);
  expect(await scrollTop(area)).toBe(600);

  // O menu sai da área rolável: aparece inteiro, mesmo sobre o cabeçalho ou a coluna vizinha.
  await card(page, "Comprar 12").getByRole("button", { name: "Ações de “Comprar 12”" }).click();
  const menu = page.getByRole("menu", { name: "Comprar 12" });
  await expect(menu).toBeVisible();
  await expect(menu).toBeInViewport({ ratio: 1 });
  expect(await menu.evaluate((element) => !element.closest(".col-body"))).toBe(true);
  await page.keyboard.press("Escape");
  expect(await scrollTop(area)).toBe(600);
});

test("o teclado traz o foco para a vista e o editor em linha continua inteiro", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 700 });
  await openProject(page);
  const first = column(page, "Comprar");
  const area = body(first);

  const title = card(page, "Comprar 30").locator(".t-click");
  await title.focus();
  await expectInColumn(card(page, "Comprar 30"));
  expect(await scrollTop(area)).toBeGreaterThan(0);

  // Mover pelo teclado acompanha a tarefa, dentro da coluna e entre colunas.
  await area.evaluate((element) => { element.scrollTop = 0; });
  await card(page, "Comprar 01").locator(".t-click").focus();
  for (let step = 2; step <= 12; step++) {
    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(async () => (await sectionTasks(page, "Comprar")).indexOf("Comprar 01")).toBe(step - 1);
    await expect(card(page, "Comprar 01").locator(".t-click")).toBeFocused();
    await expectInColumn(card(page, "Comprar 01"));
  }
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await expect.poll(async () => await sectionTasks(page, "Resolver")).toContain("Comprar 01");
  await expect(card(page, "Comprar 01").locator(".t-click")).toBeFocused();
  await expectInColumn(card(page, "Comprar 01"));

  await area.evaluate((element) => { element.scrollTop = 0; });
  await first.getByRole("button", { name: "Adicionar tarefa" }).click();
  const editor = first.locator("form.t-editor");
  await expect(editor.getByRole("textbox", { name: "Título da tarefa" })).toBeFocused();
  await expectInColumn(editor);
  for (const name of ["Nova A", "Nova B", "Nova C"]) {
    await editor.getByRole("textbox", { name: "Título da tarefa" }).fill(name);
    await page.keyboard.press("Enter");
    await expect(card(page, name)).toHaveCount(1);
    await expectInColumn(editor);
  }
  expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
  await page.screenshot({ path: test.info().outputPath("editor-na-coluna.png") });
});

test("arrastar até a borda rola a coluna sob o ponteiro e solta onde ele está", async ({ page }) => {
  await openProject(page);
  const first = column(page, "Comprar");
  const second = column(page, "Resolver");
  const start = await center(card(page, "Comprar 02"));
  const target = (await body(second).boundingBox())!;

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  expect(await scrollTop(body(second))).toBe(0);
  const bottom = { x: target.x + target.width / 2, y: target.y + target.height - 8 };
  await page.mouse.move(bottom.x, bottom.y, { steps: 8 });
  // Com o ponteiro parado na borda, só a coluna de destino rola, até o fim.
  await expect.poll(async () => (await overflow(body(second))) - (await scrollTop(body(second))), { timeout: 15_000 }).toBeLessThanOrEqual(1);
  expect(await scrollTop(body(first))).toBe(0);
  expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
  const overlay = (await page.locator(".drag-overlay").boundingBox())!;
  expect(Math.abs(overlay.y + overlay.height / 2 - bottom.y)).toBeLessThan(80);
  // O espaço de destino acompanha a rolagem.
  await expect(second.locator(".drop-gap[data-open]")).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("arrastando.png") });
  await page.mouse.up();
  await expect.poll(async () => (await sectionTasks(page, "Resolver")).slice(-2)).toEqual(["Resolver 30", "Comprar 02"]);
  await expectInColumn(card(page, "Comprar 02"));

  // E de volta para cima, na mesma coluna.
  const from = await center(card(page, "Comprar 02"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, target.y + 4, { steps: 12 });
  await expect.poll(() => scrollTop(body(second)), { timeout: 15_000 }).toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await sectionTasks(page, "Resolver"))[0]).toBe("Comprar 02");
});

test("as agendas em Painel rolam por coluna e o título da tela continua parado", async ({ page }) => {
  await openApp(page, async (write) => {
    for (const title of many("Atrasada", 25)) await write("/tasks", { title, dueDate: civil(-1) });
    // No Painel de Hoje as colunas são os projetos: as atrasadas ficam na Entrada e as de hoje em Obra.
    const project = await write("/projects", { name: "Obra" });
    for (const title of many("Hoje", 25)) await write("/tasks", { title, projectId: project.id, dueDate: civil(0) });
    for (const title of many("Amanhã", 25)) await write("/tasks", { title, dueDate: civil(1) });
    return "/#/today";
  });
  const pick = async (current: string, next: string) => {
    await page.getByRole("button", { name: `Mostrar: ${current}` }).click();
    await page.getByRole("radiogroup", { name: "Layout" }).getByRole("radio", { name: next }).click();
    await page.keyboard.press("Escape");
  };
  const compact = page.locator(".tb .compact-title");

  // A Lista continua rolando a tela; ao virar Painel, o título compacto some junto com a rolagem.
  await pick("Agenda", "Lista");
  await page.locator(".content").evaluate((element) => { element.scrollTop = 500; });
  await expect(compact).toHaveAttribute("aria-hidden", "false");
  await pick("Lista", "Painel");
  await expect(compact).toHaveAttribute("aria-hidden", "true");

  const columns = page.locator(".agenda-board .column");
  await expect(columns).toHaveCount(2);
  expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
  await body(columns.nth(1)).hover();
  await page.mouse.wheel(0, 500);
  await expect.poll(() => scrollTop(body(columns.nth(1)))).toBe(500);
  expect(await scrollTop(body(columns.nth(0)))).toBe(0);
  await expect(columns.nth(1).locator(".col-h")).toBeInViewport();
  await expect(compact).toHaveAttribute("aria-hidden", "true");
  await columns.nth(1).getByRole("button", { name: "Adicionar tarefa" }).click();
  await expectInColumn(columns.nth(1).locator("form.t-editor"));
  await page.keyboard.press("Escape");
  await page.screenshot({ path: test.info().outputPath("hoje-painel.png") });

  await page.goto("/#/upcoming");
  await pick("Lista", "Painel");
  await expect(columns).toHaveCount(7);
  expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
  await body(columns.nth(0)).hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => scrollTop(body(columns.nth(0)))).toBe(400);
  await expect(compact).toHaveAttribute("aria-hidden", "true");
});

test("em janela baixa a tela rola para as colunas continuarem usáveis", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 420 });
  await openProject(page);
  const area = body(column(page, "Comprar"));
  await expect(card(page, "Comprar 01")).toBeVisible();
  expect((await column(page, "Comprar").boundingBox())!.height).toBeGreaterThanOrEqual(280);
  expect((await pageOverflow(page)).content).toBeGreaterThan(0);
  expect(await overflow(area)).toBeGreaterThan(0);
});

test("a Lista continua rolando a tela inteira", async ({ page }) => {
  await openProject(page, "list");
  await expect(page.getByText("Comprar 01", { exact: true })).toBeVisible();
  expect((await pageOverflow(page)).content).toBeGreaterThan(1000);
  await expect(page.locator(".col-body")).toHaveCount(0);
});

test("a prévia e o destino acompanham o ponteiro durante a rolagem da Lista", async ({ page }) => {
  await openApp(page, async (write) => {
    const project = await write("/projects", { name: "Lista longa" });
    for (const name of ["Origem", "Destino"]) {
      const section = await write(`/projects/${project.id}/sections`, { name });
      for (const title of many(name, 25)) await write("/tasks", { title, projectId: project.id, sectionId: section.id });
    }
    return `/#/projects/${project.id}`;
  });

  const source = page.locator("[data-task-id]").filter({ hasText: "Origem 01" });
  const start = await center(source);
  const area = page.locator(".project-content");
  const box = (await area.boundingBox())!;
  const pointerY = box.y + box.height - 5;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, pointerY, { steps: 18 });

  // O ponteiro fica parado enquanto as duas seções passam por ele.
  await expect.poll(() => scrollTop(area)).toBeGreaterThan(0);
  const overlay = page.locator(".drag-overlay");
  const offset = async () => Math.abs((await center(overlay)).y - pointerY);
  await expect.poll(offset).toBeLessThan(2);
  const last = page.locator("[data-task-id]").filter({ hasText: "Destino 25" });
  await expect(last.locator("+ .drop-gap[data-open]")).toHaveCount(1);
  await expect.poll(offset).toBeLessThan(2);
  await page.mouse.up();
  await expect.poll(async () => (await sectionTasks(page, "Destino")).slice(-2)).toEqual(["Destino 25", "Origem 01"]);
});

test("com animações, um único espaço acompanha o ponteiro enquanto a Lista rola", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openApp(page, async (write) => {
    const project = await write("/projects", { name: "Lista longa" });
    for (const title of many("Item", 80)) await write("/tasks", { title, projectId: project.id });
    return `/#/projects/${project.id}`;
  });

  const source = page.locator("[data-task-id]").filter({ hasText: "Item 04" });
  const start = await center(source);
  const row = (await source.boundingBox())!.height;
  const area = page.locator(".project-content");
  const box = (await area.boundingBox())!;
  const pointerY = box.y + box.height - 10;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, pointerY, { steps: 18 });
  await expect.poll(() => scrollTop(area)).toBeGreaterThan(100);

  const frames = await area.evaluate(async (container, y) => {
    const samples: { targets: number; opened: number; distance: number; scrollTop: number }[] = [];
    for (let i = 0; i < 40; i++) {
      await new Promise(requestAnimationFrame);
      const gaps = Array.from(container.querySelectorAll(".drop-gap"), (gap) => gap.getBoundingClientRect());
      const targets = container.querySelectorAll(".drop-gap[data-open]");
      const target = targets[0].getBoundingClientRect();
      samples.push({
        targets: targets.length,
        opened: gaps.reduce((sum, gap) => sum + gap.height, 0),
        distance: Math.abs(target.top + target.height / 2 - y),
        scrollTop: container.scrollTop,
      });
    }
    return samples;
  }, pointerY);
  expect(await scrollTop(area)).toBeLessThan(await overflow(area));
  expect(frames.every((frame) => frame.targets === 1)).toBe(true);
  expect(Math.min(...frames.map((frame) => frame.opened))).toBeGreaterThan(row - 2);
  // O evento de rolagem e a medição podem cair em quadros diferentes.
  // Confira que o espaço volta a ficar a menos de uma linha do ponteiro em cada trecho da rolagem.
  for (let i = 0; i < frames.length; i += 10) {
    expect(Math.min(...frames.slice(i, i + 10).map((frame) => frame.distance))).toBeLessThan(row);
  }
  expect(frames.at(-1)!.scrollTop - frames[0].scrollTop).toBeGreaterThan(row * 2);
  await page.mouse.up();
});

test("a roda do mouse move a Lista e o espaço no mesmo instante durante o arraste", async ({ page }) => {
  await openApp(page, async (write) => {
    const project = await write("/projects", { name: "Lista longa" });
    for (const title of many("Item", 80)) await write("/tasks", { title, projectId: project.id });
    return `/#/projects/${project.id}`;
  });

  const source = page.locator("[data-task-id]").filter({ hasText: "Item 04" });
  const start = await center(source);
  const row = (await source.boundingBox())!.height;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, 400, { steps: 8 });
  await expect(page.locator(".drop-gap[data-open]")).toHaveCount(1);

  // Mede logo depois de cada evento, antes de o navegador desenhar ou avisar da rolagem.
  const steps = await page.evaluate(({ x, y }) => [150, 150, 150, -200].map((deltaY) => {
    const area = document.querySelector(".project-content")!;
    const before = area.scrollTop;
    document.elementFromPoint(x, y)!.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    const gap = document.querySelector(".drop-gap[data-open]")!.getBoundingClientRect();
    return { scrolled: Math.round(area.scrollTop - before), distance: Math.abs(gap.top + gap.height / 2 - y) };
  }), { x: start.x, y: 400 });
  expect(steps.map((step) => step.scrolled)).toEqual([150, 150, 150, -200]);
  expect(Math.max(...steps.map((step) => step.distance))).toBeLessThan(row * 0.6);
  await page.mouse.up();
});

test("o espaço fica centrado na prévia mesmo quando a tarefa é pega pela borda", async ({ page }) => {
  await openApp(page, async (write) => {
    const project = await write("/projects", { name: "Lista curta" });
    for (const title of many("Item", 12)) await write("/tasks", { title, projectId: project.id });
    return `/#/projects/${project.id}`;
  });

  const source = page.locator("[data-task-id]").filter({ hasText: "Item 04" });
  const box = (await source.boundingBox())!;
  const x = box.x + box.width / 2;
  const grabbed = box.y + 4;
  await page.mouse.move(x, grabbed);
  await page.mouse.down();
  await page.mouse.move(x, grabbed + 12, { steps: 4 });
  const gap = page.locator(".drop-gap[data-open]");
  const distance = async () => Math.abs((await center(gap)).y - (await center(page.locator(".drag-overlay"))).y);
  for (const rows of [1.3, 1.6, 2.3, 2.6, -1.3]) {
    await page.mouse.move(x, grabbed + rows * box.height, { steps: 6 });
    await expect.poll(distance).toBeLessThan(box.height * 0.6);
  }
  await page.mouse.up();
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  async function finger(page: Page) {
    const client = await page.context().newCDPSession(page);
    return (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", x = 0, y = 0) => client.send("Input.dispatchTouchEvent", {
      type, touchPoints: type === "touchStart" || type === "touchMove" ? [{ x, y }] : [],
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`o toque rola a coluna e o arraste alcança o fim dela (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await openProject(page);
      const first = column(page, "Comprar");
      const area = body(first);
      await expect(card(page, "Comprar 01")).toBeVisible();
      expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
      await page.getByRole("tab", { name: /^Comprar/ }).tap();
      await expect(first).toBeInViewport({ ratio: 0.99 });
      // A coluna chega ao fim da janela e o conteúdo tem folga para rolar acima das abas.
      const tabs = (await page.locator(".tabbar").boundingBox())!;
      const box = (await first.boundingBox())!;
      expect(box.height).toBeGreaterThan(400);
      expect(box.y + box.height).toBeGreaterThan(tabs.y + tabs.height);

      const touch = await finger(page);
      const swipeX = box.x + box.width / 2;
      const swipeY = tabs.y - 16;
      await touch("touchStart", swipeX, swipeY);
      for (let step = 1; step <= 10; step++) {
        await touch("touchMove", swipeX, swipeY - 30 * step);
      }
      await expect.poll(() => scrollTop(area)).toBeGreaterThan(150);
      // Cancela a inércia antes de reiniciar a posição para o arraste prolongado.
      await touch("touchCancel");
      expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
      await expect(page.getByRole("heading", { name: "Reforma", level: 1 })).toBeInViewport();
      await expect(first.locator(".col-h")).toBeInViewport();
      await page.screenshot({ path: test.info().outputPath(`celular-painel-${colorScheme}.png`) });

      await area.evaluate((element) => { element.scrollTo({ top: 0, behavior: "instant" }); });
      const from = await center(card(page, "Comprar 01"));
      await touch("touchStart", from.x, from.y);
      // O toque prolongado inicia o arraste; só então o dedo se move.
      await expect(page.locator(".drag-overlay")).toBeVisible();
      for (let step = 1; step <= 10; step++) {
        await touch("touchMove", from.x, from.y + (box.y + box.height - 6 - from.y) * step / 10);
      }
      await expect.poll(async () => (await overflow(area)) - (await scrollTop(area)), { timeout: 15_000 }).toBeLessThanOrEqual(1);
      await touch("touchEnd");
      await expect.poll(async () => (await sectionTasks(page, "Comprar")).at(-1)).toBe("Comprar 01");

      // No celular o botão do fim da coluna abre a folha de captura, já no destino certo.
      await first.getByRole("button", { name: "Adicionar tarefa" }).tap();
      await expect(page.getByRole("dialog", { name: "Adicionar tarefa" })).toContainText("Reforma / Comprar");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await scrollTop(area)).toBeGreaterThan(0);
      expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
    });
  }

  test("as colunas encaixam com respiro da borda esquerda", async ({ page }) => {
    await openProject(page);
    const left = async (name: string) => Math.round((await column(page, name).boundingBox())!.x);
    await expect(card(page, "Comprar 01")).toBeVisible();
    await expect.poll(() => left("Comprar")).toBe(16);
    await page.screenshot({ path: test.info().outputPath("celular-respiro.png") });
    // No toque, o arrasto lateral basta: as setas das bordas não aparecem.
    await expect(page.locator(".board-arrow")).toHaveCount(2);
    for (const arrow of await page.locator(".board-arrow").all()) await expect(arrow).toBeHidden();
    await page.getByRole("tab", { name: /^Resolver/ }).tap();
    await expect.poll(() => left("Resolver")).toBe(16);
    await page.getByRole("tab", { name: /^Comprar/ }).tap();
    await expect.poll(() => left("Comprar")).toBe(16);
  });

  test("logo depois de trocar de coluna, o dedo na vertical já rola a coluna", async ({ page }) => {
    await openProject(page);
    await expect(card(page, "Comprar 01")).toBeVisible();
    const left = async (name: string) => Math.round((await column(page, name).boundingBox())!.x);
    await expect.poll(() => left("Comprar")).toBe(16);
    const touch = await finger(page);
    const box = (await column(page, "Comprar").boundingBox())!;
    const y = box.y + 200;
    // Um peteleco para a esquerda leva uma coluna só.
    await touch("touchStart", 300, y);
    for (let step = 1; step <= 6; step++) await touch("touchMove", 300 - 25 * step, y);
    await touch("touchEnd");
    // Sem esperar o painel se acomodar, o dedo sobe: a coluna nova rola e o painel não volta a andar de lado.
    const area = body(column(page, "Resolver"));
    await touch("touchStart", 200, y);
    for (let step = 1; step <= 8; step++) await touch("touchMove", 200, y - 30 * step);
    await expect.poll(() => scrollTop(area)).toBeGreaterThan(100);
    await touch("touchEnd");
    await expect.poll(() => left("Resolver")).toBe(16);
  });

  test("as abas das colunas continuam levando de uma coluna a outra", async ({ page }) => {
    await openProject(page);
    await page.getByRole("tab", { name: /^Depois/ }).tap();
    await expect(column(page, "Depois")).toBeInViewport({ ratio: 0.9 });
    expect(await pageOverflow(page)).toEqual({ content: 0, document: 0 });
  });
});
