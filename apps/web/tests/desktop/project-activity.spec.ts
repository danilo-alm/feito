import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const viewport of [{ width: 1180, height: 800 }, { width: 390, height: 844 }]) {
  test.describe(`projeto com largura de ${viewport.width}px`, () => {
    test.use({ viewport });

    test("mostra tarefas sem o gráfico de atividade", async ({ page }) => {
      const workspace = newPortugueseWorkspace();
      const project = {
        ...workspace.projects[0],
        id: crypto.randomUUID(),
        isInbox: false,
        data: {
          ...workspace.projects[0].data,
          name: "Trabalho",
          view: { layout: "list", sortMode: "manual", showCompleted: true, showActivity: true } as const,
        },
      };
      workspace.projects.push(project);
      const task = await handleLocal(workspace, {
        method: "POST", path: "/tasks", body: { title: "Revisar o texto", projectId: project.id },
      });
      expect(task.status).toBe(201);
      const { id, revision } = task.body as { id: string; revision: number };
      const completed = await handleLocal(task.workspace, { method: "POST", path: `/tasks/${id}/complete`, body: { revision } });
      expect(completed.status).toBe(200);

      await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: completed.workspace } });
      await page.goto(`/#/projects/${project.id}`);
      await expect(page.getByText("Revisar o texto", { exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Atividade do projeto" })).toHaveCount(0);
      await page.getByRole("button", { name: "Mostrar: Lista" }).click();
      await expect(page.getByRole("switch", { name: "Mostrar concluídas" })).toBeVisible();
      await expect(page.getByRole("switch", { name: "Mostrar gráfico" })).toHaveCount(0);
    });
  });
}
