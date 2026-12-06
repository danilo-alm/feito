import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Sexta-feira, 4 de dezembro de 2026, ao meio-dia em Maceió. */
const NOW = new Date("2026-12-04T15:00:00Z");
const DAY = 86_400_000;
const date = (offset: number) => new Date(Date.UTC(2026, 11, 4) + offset * DAY).toISOString().slice(0, 10);

type Seed = { frequency: "daily" | "weekly" | "monthly"; dueDate: string; completions: string[] };

async function open(page: Page, title: string, { frequency, dueDate, completions }: Seed) {
  await page.clock.setFixedTime(NOW);
  let workspace = newPortugueseWorkspace();
  workspace.preferences.timezone = "America/Maceio";
  const call = async (method: string, path: string, body?: unknown, authoredAt = NOW.toISOString()) => {
    const result = await handleLocal(workspace, { method, path, body, authoredAt });
    expect(result.status, JSON.stringify(result.body)).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const { id } = await call("POST", "/tasks", { title, dueDate, recurrence: { frequency } });
  await call("POST", "/tasks", { title: "Tarefa avulsa" });
  for (const day of completions) {
    const { revision, occurrenceId } = workspace.tasks.find((task) => task.id === id)!;
    await call("POST", `/tasks/${id}/complete`, { revision, occurrenceId }, `${day}T15:00:00Z`);
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#/inbox?task=${id}`);
  return page.getByRole("region", { name: "Histórico" });
}

const daily: Seed = {
  frequency: "daily", dueDate: date(-99),
  // Falta um dia em cada cinco, e hoje ainda está em aberto.
  completions: Array.from({ length: 99 }, (_, index) => date(index - 99)).filter((_, index) => index % 5 !== 2),
};
const weekly: Seed = {
  frequency: "weekly", dueDate: "2026-09-09",
  completions: ["2026-09-09", "2026-09-16", "2026-09-25", "2026-10-07", "2026-10-14", "2026-10-21", "2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25", "2026-12-02"],
};

test("diária mostra um quadrado por dia e a conta dos últimos 30", async ({ page }) => {
  const history = await open(page, "Alongar", daily);
  await expect(history.getByText("Feita em 24 dos últimos 30 dias")).toBeVisible();
  await expect(history.getByText("Nos 30 dias anteriores, foram 24.")).toBeVisible();
  const today = history.getByRole("button", { name: "Sex 4 dez · em aberto" });
  await today.focus();
  await page.keyboard.press("ArrowUp");
  await expect(history.getByRole("button", { name: /^Qui 3 dez · concluída$/ })).toBeFocused();
  await expect(history.locator(".amap-foot")).toContainText("Qui 3 dez · concluída");
  // As setas do mapa não trocam de tarefa.
  await expect(page.getByRole("dialog", { name: "Alongar" })).toBeVisible();
});

test("semanal separa o que foi feito no prazo, com atraso e o que ficou sem fazer", async ({ page }) => {
  const history = await open(page, "Regar as plantas", weekly);
  await expect(history.getByText(/^Feita em \d+ das últimas 12 semanas$/)).toBeVisible();
  await expect(history.getByRole("button", { name: "Qua 9 set · concluída no prazo" })).toHaveAttribute("data-state", "done");
  const late = history.getByRole("button", { name: "Qua 23 set · concluída com 2 dias de atraso" });
  await expect(late).toHaveAttribute("data-state", "late");
  await late.hover();
  await expect(history.locator(".amap-foot")).toContainText("Qua 23 set · concluída com 2 dias de atraso");
  await late.focus();
  await page.keyboard.press("ArrowUp");
  await expect(history.getByRole("button", { name: /^Qua 16 set/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(history.locator(".amap-cell:focus")).toHaveAttribute("data-date", /^2026-10/);
});

test("mensal mostra um quadrado por mês", async ({ page }) => {
  const history = await open(page, "Pagar o aluguel", {
    frequency: "monthly", dueDate: "2026-08-05", completions: ["2026-08-05", "2026-09-07", "2026-10-05", "2026-11-05"],
  });
  await expect(history.getByText("Feita em 4 dos últimos 4 meses")).toBeVisible();
  await expect(history.getByText("Uma delas com atraso.")).toBeVisible();
  await expect(history.locator(".th-month")).toHaveText(["Ago", "Set", "Out", "Nov", "Dez"]);
  await expect(history.getByRole("button")).toHaveCount(4);
});

test("acompanha uma conclusão feita no detalhe e some nas tarefas avulsas", async ({ page }) => {
  const history = await open(page, "Alongar", { frequency: "daily", dueDate: date(0), completions: [] });
  await expect(history.getByText("O histórico começa na primeira conclusão.")).toBeVisible();
  await page.getByRole("dialog", { name: "Alongar" }).getByRole("button", { name: "Concluir “Alongar”" }).click();
  await expect(history.getByText("Feita uma vez até agora")).toBeVisible();
  await expect(history.getByRole("button", { name: "Sex 4 dez · concluída" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Tarefa avulsa").click();
  await expect(page.getByRole("dialog", { name: "Tarefa avulsa" })).toBeVisible();
  await expect(history).toHaveCount(0);
});

test.describe("celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const [name, seed] of [["Alongar", daily], ["Regar", weekly]] as const) {
    test(`${name}: o histórico cabe na largura e responde ao toque`, async ({ page }) => {
      const history = await open(page, name, seed);
      const cell = history.locator(".amap-cell[data-date]").last();
      // Role o detalhe antes do toque para tirar o quadrado de trás do campo fixo de comentário.
      await cell.evaluate((button) => button.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(cell).toBeInViewport({ ratio: 1 });
      await cell.tap();
      await expect(history.locator(".amap-foot")).toContainText((await cell.getAttribute("aria-label"))!);
      const box = (await history.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(await history.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    });
  }
});
