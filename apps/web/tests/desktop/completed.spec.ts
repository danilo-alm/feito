import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Sexta-feira, 4 de dezembro de 2026, ao meio-dia em Maceió. */
const NOW = "2026-12-04T15:00:00Z";

async function openCompleted(page: Page, path = "/completed") {
  await page.clock.setFixedTime(new Date(NOW));
  let workspace = newPortugueseWorkspace();
  const call = async (method: string, path: string, body: object, authoredAt = NOW) => {
    const result = await handleLocal(workspace, { method, path, body, authoredAt });
    expect(result.status, JSON.stringify(result.body)).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const project = (name: string, color: string) => call("POST", "/projects", { name, color });
  const find = (id: string) => workspace.tasks.find((task) => task.id === id)!;
  const move = (id: string, dueDate: string) => call("PATCH", `/tasks/${id}`, { revision: find(id).revision, dueDate });
  const complete = (id: string, at: string) => {
    const { revision, occurrenceId } = find(id);
    return call("POST", `/tasks/${id}/complete`, { revision, ...(occurrenceId ? { occurrenceId } : {}) }, at);
  };
  const [work, home] = [await project("Trabalho", "azul"), await project("Casa", "terracota")];

  const done = async (title: string, projectId: string | undefined, at: string, moves: string[] = []) => {
    const { id } = await call("POST", "/tasks", { title, projectId, ...(moves[0] ? { dueDate: moves[0] } : {}) });
    for (const date of moves.slice(1)) await move(id, date);
    await complete(id, at);
  };
  await done("Enviar a proposta revisada", work.id, "2026-12-03T20:48:00Z", ["2026-12-01", "2026-12-02", "2026-12-03"]);
  await done("Trocar a lâmpada do corredor", home.id, "2026-12-03T14:00:00Z");
  await done("Responder ao orçamento", work.id, "2026-12-04T12:10:00Z");
  await done("Planejar a entrega", work.id, "2026-11-24T12:00:00Z");
  await done("Revisar o contrato", work.id, "2026-11-28T12:00:00Z");
  const habit = await call("POST", "/tasks", { title: "Alongar", dueDate: "2026-12-02", recurrence: { frequency: "daily" } });
  await complete(habit.id, "2026-12-02T10:20:00Z");
  await complete(habit.id, "2026-12-04T10:20:00Z");

  const postponed = async (title: string, projectId: string, dates: string[]) => {
    const { id } = await call("POST", "/tasks", { title, projectId, dueDate: dates[0], dueTime: "09:00" });
    for (const date of dates.slice(1)) await move(id, date);
  };
  await postponed("Marcar o dentista", home.id, ["2026-11-23", "2026-11-30", "2026-12-03", "2026-12-07"]);
  await postponed("Escrever o roteiro", work.id, ["2026-12-01", "2026-12-04", "2026-12-08"]);
  await postponed("Uma vez só", work.id, ["2026-12-01", "2026-12-09"]);

  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#${path}`);
}

const summary = (page: Page) => page.getByRole("region", { name: "Resumo do período" });
const list = (page: Page) => page.getByRole("region", { name: "Tarefas concluídas" });
const entry = (page: Page, title: string) => list(page).getByRole("button", { name: title });
const bars = (page: Page) => page.getByRole("group", { name: "Conclusões do período por dia" });
const map = (page: Page) => page.getByRole("group", { name: "Conclusões por dia" });

test("resume a semana, compara com o mesmo ponto da anterior e lista por dia", async ({ page }) => {
  await openCompleted(page, "/today");
  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Concluídas" }).click();
  await expect(page.getByRole("heading", { name: "Concluídas", level: 1 })).toBeVisible();
  await expect(summary(page)).toContainText("5 tarefas concluídas");
  // A do dia 28/11 fica fora: era sábado, depois do mesmo ponto da semana.
  await expect(summary(page)).toContainText("4 a mais que no mesmo ponto da semana passada.");
  await expect(summary(page)).toContainText("1 delas tinha sido adiada.");
  await expect(summary(page).getByRole("listitem")).toHaveText(["Entrada2", "Trabalho2", "Casa1"]);
  await expect(list(page).getByRole("heading")).toHaveText(["Hoje · Sex 4 dez2", "Ontem · Qui 3 dez2", "Qua 2 dez1"]);
  await expect(entry(page, "Enviar a proposta revisada")).toContainText("17:48");
  await expect(entry(page, "Enviar a proposta revisada")).toContainText("Adiada 2 vezes");
  await expect(entry(page, "Enviar a proposta revisada").locator(".done-entry-title")).toHaveCSS("text-decoration-line", "none");
  await expect(entry(page, "Alongar").first()).toContainText("Diária");

  await entry(page, "Trocar a lâmpada do corredor").click();
  await expect(page.getByRole("dialog", { name: "Trocar a lâmpada do corredor" })).toBeVisible();
});

test("os filtros valem para o resumo e para a lista", async ({ page }) => {
  await openCompleted(page);
  // As recorrentes sempre contam: não há como tirá-las do resumo.
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(summary(page)).toContainText("5 tarefas concluídas");
  await expect(entry(page, "Alongar")).toHaveCount(2);
  await page.getByRole("button", { name: "Projeto: Todos os projetos" }).click();
  await page.getByRole("menuitem", { name: "Casa" }).click();
  await expect(summary(page)).toContainText("1 tarefa concluída");
  await expect(list(page).getByRole("button")).toHaveCount(1);
  await page.getByRole("tab", { name: "O que vem sendo adiado" }).click();
  await expect(page.getByRole("button", { name: "Projeto: Casa" })).toBeVisible();
  await expect(page.locator(".postponed-title")).toHaveText(["Marcar o dentista, adiada 3 vezes"]);
});

test("anda entre períodos e escolhe um dia nas barras e no mapa", async ({ page }) => {
  await openCompleted(page);
  await expect(page.getByRole("button", { name: "Próximo período" })).toBeDisabled();
  await bars(page).getByRole("button", { name: "Qui 3 dez · 2 concluídas" }).click();
  await expect(list(page).getByRole("heading")).toHaveText(["Ontem · Qui 3 dez2"]);
  await page.getByRole("button", { name: "Mostrar o período inteiro" }).click();
  await expect(list(page).getByRole("heading")).toHaveCount(3);
  await expect(list(page)).toBeFocused();

  await page.getByRole("button", { name: "Período anterior" }).click();
  await expect(summary(page)).toContainText("2 tarefas concluídas");
  await expect(summary(page)).toContainText("2 a mais que na semana anterior.");
  await page.getByRole("button", { name: "Próximo período" }).click();

  // Um dia do mapa em outra semana leva o período junto.
  await map(page).getByRole("button", { name: "Sáb 28 nov · 1 concluída" }).click();
  await expect(page.locator(".done-period")).toContainText("23 – 29 nov");
  await expect(list(page).getByRole("heading")).toHaveText(["Sáb 28 nov1"]);

  await page.getByRole("radio", { name: "Mês" }).click();
  await expect(page.locator(".done-period")).toContainText("Novembro de 2026");
  await expect(bars(page).getByRole("button")).toHaveCount(30);
});

test("o teclado percorre as abas, as barras e o mapa", async ({ page }) => {
  await openCompleted(page);
  await bars(page).getByRole("button", { name: /^Sex 4 dez/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(bars(page).getByRole("button", { name: /^Sex 4 dez/ })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(bars(page).getByRole("button", { name: /^Qui 3 dez/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(map(page).getByRole("button", { name: /^Sex 4 dez/ })).toBeFocused();
  await page.getByRole("tab", { name: "O que foi feito" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "O que vem sendo adiado" })).toBeFocused();
  await expect(page.locator(".postponed")).toHaveCount(2);
});

test("mostra as datas de uma tarefa adiada e tira a data com desfazer", async ({ page }) => {
  await openCompleted(page);
  await page.getByRole("tab", { name: "O que vem sendo adiado" }).click();
  const row = page.locator(".postponed").filter({ hasText: "Marcar o dentista" });
  await expect(row).toContainText("Casa · agora para Seg 7 dez · a primeira data era Seg 23 nov");
  await row.getByRole("button", { name: "Ver datas" }).click();
  await expect(row.locator("ol li")).toHaveText(["Seg 23 nov", "Seg 30 nov", "Qui 3 dez", "Seg 7 dez"]);
  await row.getByRole("button", { name: "Tirar a data" }).click();
  await expect(row).toContainText("Casa · sem data");
  await row.getByRole("button", { name: "Desfazer" }).click();
  await expect(row).toContainText("agora para Seg 7 dez");
  await expect(row).toContainText("3×");
  // O horário volta junto com a data.
  await row.locator(".postponed-title").click();
  await expect(page.getByRole("dialog")).toContainText("09:00");
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("abre por Navegar e cabe na largura", async ({ page }) => {
    await openCompleted(page, "/browse");
    await page.getByRole("link", { name: "Concluídas" }).tap();
    await expect(summary(page)).toContainText("5 tarefas concluídas");
    await expect(page.getByRole("link", { name: "Navegar" })).toHaveAttribute("aria-current", "page");
    // O resumo vem antes da lista, e os projetos e o mapa abrem por um botão.
    await expect(summary(page).getByRole("listitem")).toHaveCount(0);
    await summary(page).getByRole("button", { name: "Projetos e últimos meses" }).tap();
    await expect(summary(page).getByRole("listitem")).toHaveText(["Entrada2", "Trabalho2", "Casa1"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("radio", { name: "Mês" }).tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Voltar" }).tap();
    await expect(page).toHaveURL(/#\/browse$/);
  });
});
