import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const width of [1180, 390]) {
  test(`os cabeçalhos não mostram o total de tarefas (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(new Date("2026-12-04T15:00:00Z"));
    let workspace = newPortugueseWorkspace();
    const write = async (path: string, body: object) => {
      const result = await handleLocal(workspace, { method: "POST", path, body });
      expect(result.status).toBeLessThan(400);
      workspace = result.workspace;
      return result.body as { id: string };
    };
    const project = await write("/projects", { name: "Casa", description: "Planos da reforma" });
    const label = await write("/labels", { name: "Reforma" });
    await write("/tasks", { title: "Medir a parede", projectId: project.id, labelIds: [label.id], dueDate: "2026-12-04" });
    await write("/tasks", { title: "Comprar tinta", dueDate: "2026-12-05" });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });

    const header = page.locator(".page-h");
    for (const [route, heading, task] of [
      ["/today", "Hoje", "Medir a parede"],
      ["/upcoming", "Em breve", "Comprar tinta"],
      ["/inbox", "Entrada", "Comprar tinta"],
      [`/projects/${project.id}`, "Casa", "Medir a parede"],
      [`/labels/${label.id}`, "Reforma", "Medir a parede"],
    ]) {
      await page.goto(`/#${route}`);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await expect(page.getByText(task, { exact: true })).toBeVisible();
      await expect(header.getByText(/\b\d+\+? tarefas?\b|\bFalta(?:m)?\b.*\btarefas?\b/)).toHaveCount(0);
    }
  });

  test(`Enter salva a descrição do projeto mesmo com um caractere (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const result = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/projects", body: { name: "Casa" },
    });
    const { id } = result.body as { id: string };
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: result.workspace } },
      false, undefined, true);
    await page.goto(`/#/projects/${id}`);
    await page.getByRole("button", { name: "Adicionar uma descrição" }).click();
    const description = page.getByRole("textbox", { name: "Descrição do projeto" });
    await description.fill("A");
    await description.press("Enter");
    const edit = page.getByRole("button", { name: "Editar descrição do projeto" });
    await expect(edit).toHaveText("A");
    await expect(edit).toBeFocused();
    await page.reload();
    await expect(edit).toHaveText("A");

    await edit.click();
    await expect(description).toHaveValue("A");
    await description.fill("a".repeat(501));
    await description.press("Enter");
    await expect(page.getByText("A descrição atingiu o limite de 500 caracteres.")).toBeVisible();
    await expect(description).toBeFocused();

    await description.fill("A");
    await description.press("Shift+Enter");
    await description.press("B");
    await description.press("Enter");
    await expect(edit).toHaveText("A B");
    await page.reload();
    await edit.click();
    await expect(description).toHaveValue("A\nB");
  });
}
