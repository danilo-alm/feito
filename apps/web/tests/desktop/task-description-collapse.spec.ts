import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const long = Array.from({ length: 80 }, (_, index) => `- Item ${index + 1} do plano`).join("\n");

for (const [name, width] of [["ampla", 1180], ["estreita", 390]] as const) {
  test(`descrição longa fica recolhida até "Ver mais" em janela ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const created = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/tasks", body: { title: "Tarefa enorme", description: long },
    });
    const task = created.body as TaskDetail;
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
    await page.goto(`/#/inbox?task=${task.id}`);
    const detail = page.getByRole("dialog", { name: task.title, exact: true });
    const preview = detail.getByRole("region", { name: "Descrição", exact: true });
    const more = detail.getByRole("button", { name: "Ver mais", exact: true });

    await expect(more).toHaveAttribute("aria-expanded", "false");
    expect((await preview.boundingBox())!.height).toBeLessThan(360);
    await more.click();
    await expect.poll(async () => (await preview.boundingBox())!.height).toBeGreaterThan(1000);
    await detail.getByRole("button", { name: "Ver menos", exact: true }).click();
    await expect.poll(async () => (await preview.boundingBox())!.height).toBeLessThan(360);
    await expect(more).toBeInViewport();
  });
}

test("descrição curta não mostra \"Ver mais\"", async ({ page }) => {
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/tasks", body: { title: "Tarefa curta", description: "Só uma linha." },
  });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  await expect(detail.getByText("Só uma linha.")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Ver mais", exact: true })).toHaveCount(0);
});
