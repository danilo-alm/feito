import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Sexta-feira, 4 de dezembro de 2026, ao meio-dia em Maceió. */
const NOW = new Date("2026-12-04T15:00:00Z");

/** Dois projetos com conclusões e um sem. "Trabalho" tem quatro nas últimas quatro semanas. */
async function openProject(page: Page, name: string, { layout, archived }: { layout?: string; archived?: boolean } = {}) {
  await page.clock.setFixedTime(NOW);
  let workspace = newPortugueseWorkspace();
  workspace.preferences.timezone = "America/Maceio";
  async function write<T = { id: string; revision: number }>(method: string, path: string, body: object, authoredAt = NOW.toISOString()) {
    const result = await handleLocal(workspace, { method, path, body, authoredAt });
    expect(result.status, JSON.stringify(result.body)).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as T;
  }
  const projects: Record<string, string> = {};
  for (const [project, color] of [["Trabalho", "azul"], ["Casa", "terracota"], ["Vazio", "uva"]]) {
    projects[project] = (await write("POST", "/projects", { name: project, color })).id;
  }
  for (const [title, project, day] of [
    ["Fechar as horas", "Trabalho", "2026-12-04"], ["Enviar a proposta", "Trabalho", "2026-12-03"], ["Revisar o texto", "Trabalho", "2026-12-03"],
    ["Planejar a semana", "Trabalho", "2026-11-23"], ["Escrever o roteiro", "Trabalho", "2026-06-10"], ["Trocar a lâmpada", "Casa", "2026-12-03"],
  ]) {
    const { id, revision } = await write("POST", "/tasks", { title, projectId: projects[project] }, `${day}T12:00:00Z`);
    await write("POST", `/tasks/${id}/complete`, { revision }, `${day}T15:00:00Z`);
  }
  await write("POST", "/tasks", { title: "Definir o escopo", projectId: projects.Trabalho });
  const id = name === "Entrada" ? workspace.projects.find(({ isInbox }) => isInbox)!.id : projects[name];
  if (layout) await write("PATCH", `/projects/${id}/view`, { layout });
  if (archived) await write("POST", `/projects/${id}/archive`, { revision: workspace.projects.find((project) => project.id === id)!.revision });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(name === "Entrada" ? "/#/inbox" : `/#/projects/${id}`);
}

const activity = (page: Page) => page.getByRole("region", { name: "Atividade do projeto" });

test("conta só o projeto, por semana e por dia, e lista o que foi concluído", async ({ page }) => {
  await openProject(page, "Trabalho");
  await expect(activity(page)).toContainText("4 concluídas nas últimas 4 semanas");
  const weeks = activity(page).getByRole("group", { name: "Conclusões por semana" });
  const week = weeks.getByRole("button", { name: "30 nov – 6 dez · 3 concluídas" });
  await week.click();
  const picked = page.getByRole("region", { name: "30 nov – 6 dez" });
  await expect(picked.getByRole("listitem")).toHaveCount(3);
  await expect(picked.getByRole("heading")).toHaveText(["Sex 4 dez", "Qui 3 dez"]);
  await expect(picked).not.toContainText("Trocar a lâmpada");
  await picked.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(picked).toHaveCount(0);
  await expect(week).toBeFocused();

  await activity(page).getByRole("button", { name: "Ver por dia" }).click();
  const days = activity(page).getByRole("group", { name: "Conclusões por dia" });
  // O bloco recolhível corta o que sobra: nada pode rolar para o lado dentro dele.
  expect(await page.locator(".proj-activity-block > .collapse-in").evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await days.getByRole("button", { name: "Qui 3 dez · 2 concluídas" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(days.getByRole("button", { name: "Sex 4 dez · 1 concluída" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Sex 4 dez" }).getByRole("listitem")).toHaveCount(1);
});

test("concluir uma tarefa atualiza a faixa", async ({ page }) => {
  await openProject(page, "Trabalho");
  await expect(activity(page)).toContainText("4 concluídas");
  await page.getByRole("checkbox", { name: /Definir o escopo/ }).or(page.getByRole("button", { name: /^Concluir.*Definir o escopo/ })).first().click();
  await expect(activity(page)).toContainText("5 concluídas");
});

test("não aparece na Entrada nem em projeto sem conclusões", async ({ page }) => {
  await openProject(page, "Vazio");
  await expect(page.getByRole("button", { name: "Vazio", exact: true }).first()).toBeVisible();
  await expect(activity(page)).toHaveCount(0);
  await page.goto("/#/inbox");
  await expect(page.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  await expect(activity(page)).toHaveCount(0);
});

test("aparece em projeto arquivado e no Quadro sem tirar a altura das colunas", async ({ page }) => {
  await openProject(page, "Trabalho", { layout: "board", archived: true });
  await expect(activity(page)).toContainText("4 concluídas");
  expect((await page.locator(".board").boundingBox())!.height).toBeGreaterThanOrEqual(320);
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("mostra as semanas que cabem, sem rolagem lateral", async ({ page }) => {
    await openProject(page, "Trabalho");
    const cells = activity(page).locator(".amap-grid button");
    await expect(cells.last()).toHaveAccessibleName("30 nov – 6 dez · 3 concluídas");
    expect(await cells.count()).toBeLessThan(40);
    await cells.last().tap();
    await expect(page.getByRole("region", { name: "30 nov – 6 dez" }).getByRole("listitem")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
