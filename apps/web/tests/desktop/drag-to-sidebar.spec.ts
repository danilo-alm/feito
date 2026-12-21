import { expect, type Locator, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openApp(page: Page, start: "today" | "Casa" | "Trabalho", { layout = "list", sortMode = "manual" } = {}) {
  let workspace = newPortugueseWorkspace();
  const send = async (method: string, path: string, body?: object) => {
    const result = await handleLocal(workspace, { method, path, body });
    expect(result.status, `${method} ${path}`).toBeLessThan(300);
    workspace = result.workspace;
    return result.body as { id: string; referenceDate: string };
  };
  const { referenceDate } = await send("GET", "/navigation");
  const casa = (await send("POST", "/projects", { name: "Casa" })).id;
  const trabalho = (await send("POST", "/projects", { name: "Trabalho" })).id;
  const reunioes = (await send("POST", `/projects/${trabalho}/sections`, { name: "Reuniões" })).id;
  await send("POST", "/labels", { name: "agora" });
  const pao = (await send("POST", "/tasks", { title: "Comprar pão", projectId: casa, dueDate: referenceDate })).id;
  await send("POST", "/tasks", { title: "Fatiar o pão", projectId: casa, parentId: pao });
  await send("POST", "/tasks", { title: "Regar as plantas", projectId: casa });
  await send("POST", "/tasks", { title: "Preparar pauta", projectId: trabalho, sectionId: reunioes });
  await send("POST", "/tasks", { title: "Enviar ata", projectId: trabalho, sectionId: reunioes });
  await send("PATCH", `/projects/${trabalho}/view`, { layout });
  await send("PATCH", `/projects/${casa}/view`, { sortMode });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(start === "today" ? "/#/today" : `/#/projects/${start === "Casa" ? casa : trabalho}`);
}

const side = (page: Page, name: string) => page.locator("nav.side [data-task-drop]").filter({ hasText: name });
const row = (page: Page, title: string) => page.locator("#conteudo [data-task-id]").filter({ hasText: title });
const chip = (page: Page) => page.locator(".carry-chip");
const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + Math.min(box.width / 2, 120), y: box.y + box.height / 2 };
};

async function pick(page: Page, source: Locator) {
  const from = await middle(source);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 4, { steps: 3 });
  await expect(page.locator(".drag-overlay, .tl-ghost")).toBeVisible();
}
async function moveTo(page: Page, target: Locator) {
  const to = await middle(target);
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

/** Projeto, seção, pai e etiquetas gravados pela ponte nativa simulada. */
async function saved(page: Page, title: string) {
  return page.evaluate(async (title) => {
    const { invoke } = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const meta = await invoke("read_meta") as { generation: number; epoch: string; spaceId: string };
    type Row = { id: string; projectId: string; sectionId: string | null; parentId: string | null; isInbox: boolean; data: { name: string; title: string } };
    const local = await invoke("read_layer", { selection: { spaceId: meta.spaceId, generation: meta.generation, epoch: meta.epoch }, layer: "working" }) as
      { projects: Row[]; sections: Row[]; tasks: Row[]; labels: Row[]; taskLabels: [string, string[]][] };
    const task = local.tasks.find((item) => item.data.title === title)!;
    const project = local.projects.find((item) => item.id === task.projectId)!;
    return {
      project: project.isInbox ? "Entrada" : project.data.name,
      section: local.sections.find((item) => item.id === task.sectionId)?.data.name ?? null,
      child: !!task.parentId,
      labels: (local.taskLabels.find(([id]) => id === task.id)?.[1] ?? []).map((id) => local.labels.find((label) => label.id === id)?.data.name),
    };
  }, title);
}

test("solta uma tarefa de Hoje em outro projeto, na Entrada, numa etiqueta e em Concluídas", async ({ page }) => {
  await openApp(page, "today");
  for (const [name, expected] of [
    ["Trabalho", { project: "Trabalho", section: null }], ["Entrada", { project: "Entrada", section: null }],
    ["agora", { labels: ["agora"] }], ["Concluídas", {}],
  ] as const) {
    await pick(page, row(page, "Comprar pão"));
    await moveTo(page, side(page, name));
    await expect(side(page, name)).toHaveAttribute("data-carry-over");
    await expect(chip(page)).toBeVisible();
    await page.mouse.up();
    await expect(chip(page)).toHaveCount(0);
    // Concluir uma tarefa com subtarefas abertas pergunta antes, como no resto do app.
    if (name === "Concluídas") {
      await page.getByRole("button", { name: "Concluir tudo" }).click();
      await expect(row(page, "Comprar pão")).toHaveCount(0);
    }
    await expect.poll(() => saved(page, "Comprar pão")).toMatchObject(expected);
    await expect(page).toHaveURL(/#\/today$/);
    await expect(page.locator("nav.side [data-carry-over]")).toHaveCount(0);
  }
  expect(await saved(page, "Fatiar o pão")).toMatchObject({ project: "Entrada", child: true });
});

test("arrasta de um projeto para Hoje e para outro projeto sem abrir nada", async ({ page }) => {
  await openApp(page, "Casa");
  await pick(page, row(page, "Regar as plantas"));
  await moveTo(page, side(page, "Hoje"));
  await page.mouse.up();
  await expect(row(page, "Regar as plantas")).toContainText("Hoje");

  await pick(page, row(page, "Regar as plantas"));
  await moveTo(page, side(page, "Trabalho"));
  await page.mouse.up();
  await expect(row(page, "Regar as plantas")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Casa", level: 1 })).toBeVisible();
  expect(await saved(page, "Regar as plantas")).toMatchObject({ project: "Trabalho", section: null });
});

for (const [layout, group] of [["list", "Reuniões"], ["board", "Coluna Reuniões"], ["table", "Reuniões"]] as const) {
  test(`continuar segurando abre o projeto e a tarefa cai entre as da seção (${layout})`, async ({ page }) => {
    await openApp(page, "Casa", { layout });
    await pick(page, row(page, "Regar as plantas"));
    await moveTo(page, side(page, "Trabalho"));
    await expect(side(page, "Trabalho")).toHaveAttribute("data-carry-over", "hold");
    await expect(page.getByRole("heading", { name: "Trabalho", level: 1 })).toBeVisible();
    await expect(chip(page)).toBeVisible();

    const section = page.getByRole(layout === "table" ? "rowgroup" : "region", { name: group, exact: true });
    const box = (await row(page, "Enviar ata").boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 3, { steps: 8 });
    await expect(section.locator(".drop-gap[data-open]")).toHaveCount(1);
    await page.mouse.up();
    await expect(section.locator("[data-task-id]")).toHaveText([/Preparar pauta/, /Regar as plantas/, /Enviar ata/]);
    await expect(page.locator(".drag-overlay, .drop-gap[data-open]")).toHaveCount(0);
    await expect.poll(() => saved(page, "Regar as plantas")).toMatchObject({ project: "Trabalho", section: "Reuniões" });
  });
}

test("uma subtarefa levada a outro projeto vira tarefa principal na seção", async ({ page }) => {
  await openApp(page, "Casa");
  await pick(page, row(page, "Fatiar o pão"));
  await moveTo(page, side(page, "Trabalho"));
  await expect(page.getByRole("heading", { name: "Trabalho", level: 1 })).toBeVisible();
  await moveTo(page, row(page, "Enviar ata"));
  await page.mouse.up();
  await expect.poll(() => saved(page, "Fatiar o pão")).toMatchObject({ project: "Trabalho", section: "Reuniões", child: false });
});

test("Esc cancela depois de abrir o projeto e a tarefa fica onde estava", async ({ page }) => {
  await openApp(page, "Casa");
  await pick(page, row(page, "Regar as plantas"));
  await moveTo(page, side(page, "Trabalho"));
  await expect(page.getByRole("heading", { name: "Trabalho", level: 1 })).toBeVisible();
  await moveTo(page, row(page, "Enviar ata"));
  await page.keyboard.press("Escape");
  await expect(chip(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByText("Arraste cancelado — a tarefa voltou ao lugar")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await saved(page, "Regar as plantas")).toMatchObject({ project: "Casa" });
});

test("leva ao menu lateral uma tarefa de um projeto com ordenação automática", async ({ page }) => {
  await openApp(page, "Casa", { sortMode: "date" });
  await pick(page, row(page, "Regar as plantas"));
  await moveTo(page, side(page, "Entrada"));
  await page.mouse.up();
  await expect(row(page, "Regar as plantas")).toHaveCount(0);
  expect(await saved(page, "Regar as plantas")).toMatchObject({ project: "Entrada" });
});

test.describe("com toque numa tela larga", () => {
  test.use({ hasTouch: true });

  test("segura, abre o projeto e solta na seção com o mesmo toque", async ({ page }) => {
    await openApp(page, "today");
    const client = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", point?: { x: number; y: number }) =>
      client.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
    const from = await middle(row(page, "Comprar pão"));
    const project = await middle(side(page, "Trabalho"));
    await touch("touchStart", from);
    await expect(chip(page)).toBeVisible();
    for (let step = 1; step <= 6; step++) {
      await touch("touchMove", { x: from.x + (project.x - from.x) * step / 6, y: from.y + (project.y - from.y) * step / 6 });
    }
    await expect(page.getByRole("heading", { name: "Trabalho", level: 1 })).toBeVisible();
    await touch("touchMove", await middle(row(page, "Enviar ata")));
    await expect(page.locator(".drop-gap[data-open]")).toHaveCount(1);
    await touch("touchEnd");
    await expect.poll(() => saved(page, "Comprar pão")).toMatchObject({ project: "Trabalho", section: "Reuniões" });
  });
});
