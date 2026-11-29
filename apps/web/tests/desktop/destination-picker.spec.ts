import { expect, type Page } from "@playwright/test";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openToday(page: Page) {
  let workspace: Workspace = newPortugueseWorkspace();
  const write = async (path: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  await write("/projects", { name: "Casa" });
  const work = await write("/projects", { name: "Obra" });
  await write(`/projects/${work.id}/sections`, { name: "Comprar" });
  await write("/tasks", { title: "Regar as plantas", dueDate: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Maceio" }).format(new Date()) });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");
}

test("O destino só pergunta a seção quando o projeto tem mais de uma", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Adicionar tarefa para hoje" }).click();
  const destination = page.getByRole("button", { name: "Projeto", exact: true });
  const list = page.getByRole("listbox", { name: "Destino" });

  // Só a seção padrão: o clique no projeto já escolhe e fecha o seletor.
  await destination.click();
  await list.getByRole("button", { name: "Casa" }).click();
  await expect(list).toHaveCount(0);
  await expect(destination).toContainText("Casa");

  // Reaberto, o projeto atual aparece marcado, sem seções, e continua escolhível.
  await destination.click();
  await expect(list.getByRole("option", { name: "Casa" })).toHaveAttribute("aria-selected", "true");
  await expect(list.getByRole("option", { name: "Sem seção" })).toHaveCount(0);
  await list.getByRole("option", { name: "Casa" }).click();
  await expect(list).toHaveCount(0);

  // Com outra seção, a escolha continua sendo da pessoa.
  await destination.click();
  await list.getByRole("button", { name: "Obra" }).click();
  await expect(list.getByRole("option", { name: "Sem seção" })).toBeVisible();
  await list.getByRole("option", { name: "Comprar" }).click();
  await expect(destination).toContainText("Obra / Comprar");

  // Volta ao projeto sem seções por um clique só, com os dados já carregados.
  await destination.click();
  await list.getByRole("button", { name: "Casa" }).click();
  await expect(list).toHaveCount(0);
  await expect(destination).toContainText("Casa");
});

test("“Mover para…” move direto para um projeto que só tem a seção padrão", async ({ page }) => {
  await openToday(page);
  const task = page.locator("[data-task-id]").filter({ hasText: "Regar as plantas" });
  const dialog = page.getByRole("dialog", { name: "Mover para…" });
  const move = async () => {
    await task.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Mover para…" }).click();
  };

  await move();
  await dialog.getByRole("option", { name: "Casa" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(task).toContainText("Casa");

  await move();
  await dialog.getByRole("option", { name: "Obra" }).click();
  await expect(dialog.getByRole("option", { name: "Sem seção" })).toBeVisible();
  await dialog.getByRole("option", { name: "Comprar" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(task).toContainText("Obra");

  // De volta, com as seções do projeto anterior ainda abertas na janela.
  await move();
  await dialog.getByRole("option", { name: "Casa" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(task).toContainText("Casa");
});
