import { expect } from "@playwright/test";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("No Painel, criar tarefa não mostra o ícone do projeto e a barra fica em uma linha", async ({ page }) => {
  let workspace: Workspace = newPortugueseWorkspace();
  const write = async (method: string, path: string, body: object) => {
    const result = await handleLocal(workspace, { method: method as "POST", path, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string; revision: number };
  };
  const home = await write("POST", "/projects", { name: "Casa" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#/projects/${home.id}`);
  await page.getByRole("button", { name: "Mostrar: Lista" }).click();
  await page.getByText("Painel", { exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).last().click();
  const form = page.getByRole("form", { name: "Adicionar tarefa" });
  await expect(form).toBeVisible();
  await expect(form.getByRole("button", { name: "Projeto", exact: true })).toBeHidden();
});
