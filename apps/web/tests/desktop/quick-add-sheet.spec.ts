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

    test("mantém as pílulas de adicionar tarefa numa linha só, ao lado do envio", async ({ page }) => {
      const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/projects", body: { name: PROJECT } });
      const project = created.body as { id: string };
      await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
      await page.goto(`/#/projects/${project.id}`);
      await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().tap();
      const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
      await expect(editor.getByRole("button", { name: "Adicionar tarefa", exact: true })).toBeInViewport({ ratio: 1 });
      // Como no app: uma linha de pílulas que rola de lado, com o projeto entre elas, e o ↑ fixo à direita.
      const layout = await editor.locator(".te-row").evaluate((row) => {
        const bounds = row.getBoundingClientRect();
        const chips = row.querySelector(".chips")!;
        const pills = [...chips.children].filter((item) => item.getClientRects().length).map((item) => item.getBoundingClientRect());
        const send = row.querySelector(".te-send")!.getBoundingClientRect();
        return {
          rows: new Set(pills.map((item) => Math.round(item.top + item.height / 2))).size,
          scrolls: chips.scrollWidth > chips.clientWidth,
          sendInside: send.right <= bounds.right + 0.5 && send.left >= chips.getBoundingClientRect().right - 0.5,
          project: !!chips.querySelector(".te-dest"),
        };
      });
      expect(layout).toEqual({ rows: 1, scrolls: true, sendInside: true, project: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}

test.describe("celular de 320 px", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test("mantém a linha de adicionar tarefa dentro da folha", async ({ page }) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/inbox");
    await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().tap();
    const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
    await expect(editor.getByRole("button", { name: "Adicionar tarefa", exact: true })).toBeInViewport({ ratio: 1 });
    await expect(editor.getByRole("button", { name: "Mais opções", exact: true })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
