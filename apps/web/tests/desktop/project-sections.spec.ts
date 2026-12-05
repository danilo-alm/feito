import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("recolhe somente a seção escolhida e mantém o estado entre Lista e Tabela", async ({ page }) => {
  let workspace = newPortugueseWorkspace();
  const create = async (path: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path, body });
    expect(result.status).toBe(201);
    workspace = result.workspace;
    return (result.body as { id: string }).id;
  };
  const projectId = await create("/projects", { name: "Casa" });
  for (const [name, title] of [["Jardim", "Regar as plantas"], ["Cozinha", "Comprar pão"]]) {
    const sectionId = await create(`/projects/${projectId}/sections`, { name });
    await create("/tasks", { title, projectId, sectionId });
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#/projects/${projectId}`);

  const garden = page.getByRole("region", { name: "Jardim", exact: true });
  const kitchen = page.getByRole("region", { name: "Cozinha", exact: true });
  const addTask = { name: "Adicionar tarefa", exact: true };
  const collapse = garden.getByRole("button", { name: "Recolher seção" });
  const expand = garden.getByRole("button", { name: "Expandir seção" });
  await expect(garden.getByText("Regar as plantas", { exact: true })).toBeInViewport();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.press("Enter");
  await expect(expand).toBeFocused();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(garden.getByRole("button", addTask)).toHaveCount(0);
  await expect(garden.getByText("Regar as plantas", { exact: true })).not.toBeInViewport();
  await expect(kitchen.getByText("Comprar pão", { exact: true })).toBeInViewport();

  await page.getByRole("button", { name: "Mostrar: Lista" }).click();
  await page.getByRole("radiogroup", { name: "Layout do projeto" }).getByRole("radio", { name: "Tabela" }).click();
  await page.keyboard.press("Escape");

  const tableGarden = page.getByRole("rowgroup", { name: "Jardim", exact: true });
  const tableKitchen = page.getByRole("rowgroup", { name: "Cozinha", exact: true });
  const tableExpand = tableGarden.getByRole("button", { name: "Expandir seção" });
  const gardenTask = tableGarden.getByRole("button", { name: "Regar as plantas", exact: true });
  await expect(tableExpand).toHaveAttribute("aria-expanded", "false");
  await expect(gardenTask).toHaveCount(0);
  await expect(tableKitchen.getByRole("button", { name: "Comprar pão", exact: true })).toBeInViewport();
  await tableExpand.click();
  await expect(gardenTask).toBeInViewport();
  await expect(tableGarden.getByRole("button", addTask)).toBeVisible();
  await tableGarden.getByRole("button", { name: "Recolher seção" }).click();
  await expect(gardenTask).toHaveCount(0);
});
