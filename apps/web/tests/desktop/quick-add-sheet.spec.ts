import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const PROJECT = "Reforma completa da sala de estar e do corredor";

test("abre o diálogo de adicionar tarefa a um quarto da altura da janela", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/inbox");
  const add = page.getByRole("navigation", { name: "Navegação principal" }).getByRole("button", { name: "Adicionar tarefa" });
  await add.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Adicionar tarefa" });
  await expect(dialog.getByLabel("Título da tarefa")).toBeFocused();

  for (const height of [800, 400]) {
    await page.setViewportSize({ width: 1180, height });
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.y).toBeCloseTo(height / 4);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(1180 / 2);
    await expect(dialog.getByRole("button", { name: "Adicionar tarefa", exact: true })).toBeInViewport();
  }

  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
});

for (const width of [375, 402]) {
  test.describe(`celular de ${width} px`, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

    test("mantém o rodapé de adicionar tarefa numa linha só", async ({ page }) => {
      const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/projects", body: { name: PROJECT } });
      const project = created.body as { id: string };
      await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
      await page.goto(`/#/projects/${project.id}`);
      await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().tap();
      const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
      await expect(editor.getByRole("button", { name: "Adicionar tarefa", exact: true })).toBeInViewport({ ratio: 1 });
      const layout = await editor.locator(".te-foot").evaluate((foot) => {
        const bounds = foot.getBoundingClientRect();
        const items = [...foot.children].filter((item) => item.getClientRects().length).map((item) => item.getBoundingClientRect());
        const pill = foot.querySelector(".pill")!;
        const pillBox = pill.getBoundingClientRect();
        return {
          rows: new Set(items.map((item) => Math.round(item.top + item.height / 2))).size,
          overflow: items.some((item) => item.right > bounds.right + 0.5 || item.left < bounds.left - 0.5),
          iconsInsidePill: [...pill.querySelectorAll("svg")].every((icon) => icon.getBoundingClientRect().right <= pillBox.right + 0.5),
          nameTruncated: pill.querySelector(".te-dest")!.scrollWidth > pill.querySelector(".te-dest")!.clientWidth,
        };
      });
      expect(layout).toEqual({ rows: 1, overflow: false, iconsInsidePill: true, nameTruncated: true });
    });
  });
}

test.describe("celular de 320 px", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test("quebra o rodapé de adicionar tarefa sem vazar da folha", async ({ page }) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/inbox");
    await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().tap();
    const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
    await expect(editor.getByRole("button", { name: "Adicionar tarefa", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(editor.getByRole("button", { name: "Cancelar", exact: true })).toBeInViewport({ ratio: 1 });
  });
});
