import type { FocusHistory, FocusSessionView } from "@feito/core/types";
import { expect, row, test } from "./fixtures";

// O relógio começa 16 minutos no passado: ao avançar, a fase de 15 minutos termina sem esperar de verdade.
const behind = 16 * 60_000;

test("foca numa tarefa, espera o clique para a pausa e guarda o resumo com nota", async ({ page, api, isMobile }) => {
  test.skip(isMobile, "Sidebar e barra superior são do desktop; o celular entra pelo Navegar");
  const title = `Revisar relatório ${Date.now()}`;
  const task = await api<{ id: string }>("POST", "/tasks", { title });
  const current = await api<FocusSessionView>("GET", "/focus-sessions/current");
  if (current.session) await api("POST", `/focus-sessions/${current.session.id}/end`);

  await page.clock.install({ time: Date.now() - behind });
  await page.goto("/inbox");
  await row(page, title).getByRole("button", { name: /Ações de/ }).click();
  await page.getByRole("menuitem", { name: "Focar nesta tarefa" }).click();
  const dialog = page.getByRole("dialog", { name: "Começar foco" });
  await expect(dialog.getByRole("checkbox", { name: title })).toBeChecked();
  // O projeto é escolhido numa lista própria, não num select nativo, e a troca de aba mantém a escolha de tarefas.
  await dialog.getByRole("tab", { name: "Projeto" }).click();
  await expect(dialog.getByRole("radiogroup", { name: "Projeto" }).getByRole("radio", { name: /Entrada/ })).toBeVisible();
  await expect(dialog.locator("select")).toHaveCount(0);
  await dialog.getByRole("tab", { name: "Tarefas" }).click();
  await expect(dialog.getByRole("checkbox", { name: title })).toBeChecked();
  // Os três tempos são escolhidos pela pessoa: digitando ou pelos botões.
  await dialog.getByRole("textbox", { name: "Foco" }).fill("15");
  await dialog.getByRole("textbox", { name: "Pausa", exact: true }).fill("5");
  await dialog.getByRole("button", { name: /Diminuir pausa$/i }).click();
  await dialog.getByRole("button", { name: /Diminuir pausa$/i }).click();
  await expect(dialog.getByRole("textbox", { name: "Pausa", exact: true })).toHaveValue("3");
  await expect(dialog.getByRole("textbox", { name: "Pausa longa" })).toBeVisible();
  await dialog.getByRole("button", { name: "Começar 15 min" }).click();
  await expect(dialog).toBeHidden();

  const nav = page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: /^Foco/ });
  await expect(nav).toContainText(/1[45]:\d\d/);
  await nav.click();
  const timer = page.getByRole("region", { name: "Foco" });
  await expect(page.getByRole("timer")).toHaveText(/1[45]:\d\d/);
  await expect(page.getByRole("list", { name: "Plano" }).getByRole("button", { name: title })).toBeVisible();

  // Nada avança sozinho: o fim do foco avisa e espera o clique.
  await page.clock.fastForward(behind);
  await expect(page.getByText("Foco concluído").first()).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^\+\d+:\d\d$/);
  await expect(timer.getByText("O tempo a mais aparece só como informação e não conta como foco.")).toBeVisible();
  await expect(timer).toContainText("1 pomodoro · 15 min de foco");
  await timer.getByRole("button", { name: "Começar pausa" }).click();
  await expect(page.getByRole("region", { name: "Pausa" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^[23]:\d\d$/);

  // Outra aba do mesmo navegador mostra o mesmo cronômetro.
  const other = await page.context().newPage();
  await other.goto("/focus");
  await expect(other.getByRole("region", { name: "Pausa" })).toBeVisible();
  await other.close();

  await page.getByRole("button", { name: "Encerrar sessão" }).click();
  const summary = page.getByRole("dialog", { name: "Resumo da sessão" });
  await expect(summary).toContainText("15 min");
  await summary.getByRole("textbox", { name: "Nota" }).fill("Relatório revisado pela metade");
  await summary.getByRole("button", { name: "Salvar e fechar" }).click();
  await expect(summary).toBeHidden();
  await expect(page.getByRole("button", { name: /Relatório revisado pela metade/ })).toBeVisible();

  // A sessão chega ao servidor pela fila.
  await expect.poll(async () => (await api<FocusSessionView>("GET", "/focus-sessions/current")).session).toBeNull();
  const today = (await api<FocusSessionView>("GET", "/focus-sessions/current")).referenceDate;
  await expect.poll(async () => (await api<FocusHistory>("GET", `/focus-sessions?from=${today}&to=${today}`)).sessions
    .find(({ scope }) => scope.kind === "tasks" && scope.taskIds.includes(task.id))?.note).toBe("Relatório revisado pela metade");
});
