import { expect } from "@playwright/test";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("O destino só pergunta a seção quando o projeto tem mais de uma", async ({ page }) => {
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
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");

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
