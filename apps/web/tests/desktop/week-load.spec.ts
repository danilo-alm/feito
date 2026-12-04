import { expect, type Page } from "@playwright/test";
import type { Layout } from "@feito/core/types";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Sexta-feira, 4 de dezembro de 2026, ao meio-dia em Maceió. "Em breve" começa no sábado, 5. */
const NOW = new Date("2026-12-04T15:00:00Z");

async function openUpcoming(page: Page, { weeks = 8, layout = "list" as Layout, daily = false } = {}) {
  await page.clock.setFixedTime(NOW);
  let workspace = newPortugueseWorkspace();
  workspace.preferences.upcomingLayout = layout;
  const write = async (path: string, body: object, authoredAt?: string) => {
    const result = await handleLocal(workspace, { method: "POST", path, body, authoredAt });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string; revision: number };
  };
  // Duas conclusões em cada segunda e uma em cada quarta: ritmo de 3 por semana.
  for (let week = 1; week <= weeks; week++) {
    for (const day of ["2026-12-07", "2026-12-07", "2026-12-09"]) {
      const at = new Date(Date.parse(`${day}T15:00:00Z`) - week * 7 * 86_400_000).toISOString();
      const { id, revision } = await write("/tasks", { title: "Feita" }, at);
      await write(`/tasks/${id}/complete`, { revision }, at);
    }
  }
  for (const [title, dueDate] of [
    ["Planejar a semana", "2026-12-07"], ["Marcar o dentista", "2026-12-07"], ["Pagar a internet", "2026-12-07"],
    ["Comprar ração", "2026-12-07"], ["Regar as plantas", "2026-12-09"], ["Renovar o seguro", "2026-12-14"],
  ]) await write("/tasks", { title, dueDate });
  if (daily) await write("/tasks", { title: "Alongar", dueDate: "2026-12-07", recurrence: { frequency: "daily" } });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/upcoming");
  await expect(page.getByText("Planejar a semana")).toBeVisible();
}

const summary = (page: Page) => page.locator(".week-load");
const day = (page: Page, name: string) => page.getByRole("list", { name: "Dias da semana" }).getByRole("listitem", { name: new RegExp(`^${name},`) });

test("compara a semana com o ritmo e marca o dia acima dele", async ({ page }) => {
  await openUpcoming(page);
  await expect(summary(page)).toContainText("5 tarefas para os próximos 7 dias. Você costuma concluir 3 por semana.");
  await expect(summary(page)).toContainText("O dia mais acima do ritmo é Seg 7 dez: 4 tarefas, e você costuma concluir 2.");
  await expect(day(page, "Seg 7 dez")).toHaveAccessibleName("Seg 7 dez, 4 tarefas, ritmo de 2");
  await expect(page.locator(".day-load.over")).toHaveCount(1);
  await expect(page.locator("#day-2026-12-07")).toContainText("2 acima do seu ritmo");
  await expect(page.locator("#day-2026-12-09")).not.toContainText("acima do seu ritmo");
});

test("deixa as tarefas diárias fora da conta e avisa", async ({ page }) => {
  await openUpcoming(page, { daily: true });
  await expect(page.locator("#day-2026-12-07")).toContainText("Alongar");
  await expect(summary(page)).toContainText("5 tarefas para os próximos 7 dias. Você costuma concluir 3 por semana. As tarefas diárias ficam fora da conta.");
});

test("acompanha a mudança de data, a conclusão e a semana mostrada", async ({ page }) => {
  await openUpcoming(page);
  await page.getByRole("button", { name: "Pagar a internet", exact: true }).hover();
  await page.getByRole("button", { name: "Agendar “Pagar a internet”" }).click();
  await page.getByRole("button", { name: "Terça, 8 de dezembro" }).click();
  await expect(day(page, "Ter 8 dez")).toHaveAccessibleName("Ter 8 dez, 1 tarefa, ritmo de 0");
  await expect(summary(page)).toContainText("5 tarefas para os próximos 7 dias.");
  // Uma tarefa a mais que a média não chega a ser um aviso.
  await expect(page.locator("#day-2026-12-07")).not.toContainText("acima do seu ritmo");
  await page.getByRole("button", { name: /^Concluir “Comprar ração”/ }).click();
  await expect(summary(page)).toContainText("4 tarefas para os próximos 7 dias.");
  await expect(page.locator("#day-2026-12-07")).not.toContainText("acima do seu ritmo");
  await page.getByRole("button", { name: "Próxima semana" }).click();
  await expect(summary(page)).toContainText("12 – 18 dez: 1 tarefa. Você costuma concluir 3 por semana.");
  await expect(summary(page)).toContainText("Nenhum dia passa do seu ritmo.");
  await expect(day(page, "Seg 14 dez")).toHaveAccessibleName("Seg 14 dez, 1 tarefa, ritmo de 2");
});

test("o filtro da tela não muda a carga", async ({ page }) => {
  await openUpcoming(page);
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("dentista");
  await expect(page.getByText("Planejar a semana")).toBeHidden();
  await expect(summary(page)).toContainText("5 tarefas para os próximos 7 dias.");
});

test("sem três semanas de histórico, a tela fica como antes", async ({ page }) => {
  await openUpcoming(page, { weeks: 2 });
  await expect(day(page, "Seg 7 dez")).toHaveAccessibleName("Seg 7 dez, 4 tarefas");
  await expect(page.locator(".week-load, .day-load, .day-over, .week-load-legend")).toHaveCount(0);
});

for (const layout of ["board", "calendar"] as const) {
  test(`mostra só o resumo em ${layout === "board" ? "Painel" : "Calendário"}`, async ({ page }) => {
    await openUpcoming(page, { layout });
    await expect(summary(page)).toContainText("5 tarefas para os próximos 7 dias.");
    await expect(page.locator(".day-load, .week-load-legend")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`${layout}.png`) });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const width of [1180, 390]) {
    test(`cabe em ${width} px no tema ${colorScheme === "light" ? "claro" : "escuro"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme });
      await openUpcoming(page);
      await expect(page.locator(".day-load")).toHaveCount(7);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: test.info().outputPath(`carga-${width}-${colorScheme}.png`) });
    });
  }
}
