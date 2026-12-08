import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const width of [390, 1180]) {
  test(`o seletor do Foco só rola quando o diálogo não cabe (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 950 });
    let workspace = newPortugueseWorkspace();
    for (let number = 1; number <= 7; number++) {
      ({ workspace } = await handleLocal(workspace, {
        method: "POST", path: "/tasks", body: { title: `Tarefa ${number}`, dueDate: "2020-01-02" },
      }));
    }
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
    await page.goto("/#/focus");
    await page.getByRole("button", { name: "Começar foco", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Começar foco" });
    await dialog.getByRole("tab", { name: "Tarefas" }).click();
    const list = dialog.getByRole("group", { name: "Tarefas do plano" });
    await expect(list.getByRole("checkbox")).toHaveCount(7);
    const overflow = () => dialog.evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    expect(await overflow()).toBe(0);

    await page.setViewportSize({ width, height: 520 });
    await expect.poll(overflow).toBeGreaterThan(0);
    await list.getByRole("checkbox", { name: /Tarefa 7/ }).check();
    await expect(dialog.getByRole("button", { name: /Começar \d+ min/ })).toBeInViewport();
  });
}
