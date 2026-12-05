import { expect, type Locator, type Page } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function pastePhoto(page: Page) {
  const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Planta" } });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);
  const dialog = page.getByRole("dialog", { name: "Planta" });
  await dialog.getByRole("textbox", { name: "Título", exact: true }).evaluate(async (element) => {
    // Grade de 2400x1600 para que o tamanho real seja maior que a foto inteira na tela.
    const canvas = Object.assign(document.createElement("canvas"), { width: 2400, height: 1600 });
    const context = canvas.getContext("2d")!;
    for (let x = 0; x < 24; x++) for (let y = 0; y < 16; y++) {
      context.fillStyle = (x + y) % 2 ? "#2B7A58" : "#E8C547";
      context.fillRect(x * 100, y * 100, 100, 100);
    }
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([png], "planta.png", { type: "image/png" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  return dialog;
}

async function openPhoto(page: Page) {
  const dialog = await pastePhoto(page);
  await dialog.getByRole("button", { name: "Abrir planta.png" }).click();
  const viewer = page.getByRole("dialog", { name: "planta.png" });
  await expect(viewer.getByRole("img", { name: "planta.png" })).toBeVisible();
  return viewer;
}

const scaleOf = (image: Locator) => image.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
const offsetOf = (image: Locator) => image.evaluate((element) => {
  const matrix = new DOMMatrix(getComputedStyle(element).transform);
  return { x: matrix.e, y: matrix.f };
});

test("amplia a foto com ⌘ e a roda, arrasta e volta pelos botões", async ({ page }) => {
  const viewer = await openPhoto(page);
  const image = viewer.getByRole("img", { name: "planta.png" });
  const tools = viewer.getByRole("toolbar", { name: "Zoom" });
  await expect(tools.getByRole("button", { name: "Diminuir zoom" })).toBeDisabled();
  await expect(tools.getByRole("button", { name: "Ajustar à tela" })).toBeDisabled();
  await page.screenshot({ path: "test-results/desktop/photo-zoom-fit.png" });

  // ⌘ com a roda do mouse, perto do canto superior esquerdo: o ponto sob o cursor fica parado.
  const box = (await image.boundingBox())!;
  const point = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25 };
  await image.dispatchEvent("wheel", { deltaY: -100, deltaMode: 0, metaKey: true, clientX: point.x, clientY: point.y });
  expect(await scaleOf(image)).toBeCloseTo(Math.exp(0.5), 2);
  const zoomed = await offsetOf(image);
  expect(zoomed.x).toBeGreaterThan(0);
  expect(zoomed.y).toBeGreaterThan(0);
  await expect(tools.getByRole("button", { name: "Ajustar à tela" })).toBeEnabled();

  // A roda sem ⌘ não amplia, e arrastar move a foto.
  await image.dispatchEvent("wheel", { deltaY: -100, deltaMode: 0, clientX: point.x, clientY: point.y });
  expect(await scaleOf(image)).toBeCloseTo(Math.exp(0.5), 2);
  const before = await offsetOf(image);
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x - 60, center.y - 30, { steps: 4 });
  await page.mouse.up();
  const after = await offsetOf(image);
  expect(after.x).toBeCloseTo(before.x - 60, 0);
  expect(after.y).toBeCloseTo(before.y - 30, 0);
  await page.screenshot({ path: "test-results/desktop/photo-zoom-zoomed.png" });

  // Com a foto ampliada, as setas movem a foto e não trocam de foto.
  await image.click();
  await page.keyboard.press("ArrowRight");
  expect((await offsetOf(image)).x).toBeCloseTo(after.x - 80, 0);

  await tools.getByRole("button", { name: "Tamanho real" }).click();
  await expect(tools).toContainText("100%");
  await tools.getByRole("button", { name: "Aumentar zoom" }).click();
  await expect(tools).toContainText("150%");
  await tools.getByRole("button", { name: "Ajustar à tela" }).click();
  expect(await scaleOf(image)).toBe(1);
  expect(await offsetOf(image)).toEqual({ x: 0, y: 0 });

  // Atalhos de teclado: + amplia, 0 volta à foto inteira.
  await page.keyboard.press("+");
  expect(await scaleOf(image)).toBeCloseTo(1.5, 2);
  await page.keyboard.press("0");
  expect(await scaleOf(image)).toBe(1);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
});

test("no celular, a barra de zoom tem botões de 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const viewer = await openPhoto(page);
  const zoomIn = viewer.getByRole("toolbar", { name: "Zoom" }).getByRole("button", { name: "Aumentar zoom" });
  expect((await zoomIn.boundingBox())!.height).toBe(44);
  await zoomIn.click();
  await page.screenshot({ path: "test-results/desktop/photo-zoom-mobile.png" });
});

test("exclui a foto pelo X que aparece sobre a miniatura", async ({ page }) => {
  const dialog = await pastePhoto(page);
  const tile = dialog.getByRole("button", { name: "Abrir planta.png" });
  const remove = dialog.getByRole("button", { name: "Excluir planta.png" });
  await expect(tile).toBeVisible();
  await expect(remove).toHaveCSS("opacity", "0");
  await tile.hover();
  await expect(remove).toHaveCSS("opacity", "1");
  const [tileBox, removeBox] = [(await tile.boundingBox())!, (await remove.boundingBox())!];
  expect(removeBox.x + removeBox.width).toBeCloseTo(tileBox.x + tileBox.width - 5, 0);
  expect(removeBox.y).toBeCloseTo(tileBox.y + 5, 0);
  await page.screenshot({ path: "test-results/desktop/photo-tile-remove.png" });
  await remove.click();
  await page.getByRole("dialog", { name: "Excluir “planta.png”?" }).getByRole("button", { name: "Excluir" }).click();
  await expect(tile).toBeHidden();
});
