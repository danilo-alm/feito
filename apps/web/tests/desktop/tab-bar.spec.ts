import { expect, type Locator, type Page } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const tabs = (page: Page) => page.getByRole("navigation", { name: "Navegação" });
const tab = (page: Page, name: string) => tabs(page).getByRole("link", { name });
const bubble = (page: Page) => page.locator(".tab-bubble");
const box = async (locator: Locator) => (await locator.boundingBox())!;

/** Toque sintético na pílula: o navegador de teste não arrasta com o dedo, então os eventos de ponteiro vão direto. */
async function touch(page: Page, type: "pointerdown" | "pointermove" | "pointerup", target: Locator) {
  const { x, y, width, height } = await box(target);
  await page.evaluate(({ type, clientX, clientY }) => {
    document.elementFromPoint(clientX, clientY)!.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 1, pointerType: "touch", isPrimary: true, clientX, clientY,
    }));
  }, { type, clientX: x + width / 2, clientY: y + height / 2 });
}

test.describe("pílula de abas no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");
  });

  test("a bolha fica sob a aba atual e cresce enquanto o dedo a segura", async ({ page }) => {
    await expect(tab(page, "Hoje")).toHaveAttribute("aria-current", "page");
    const resting = await box(bubble(page));
    expect(resting.x).toBeCloseTo((await box(tab(page, "Hoje"))).x, 0);
    await touch(page, "pointerdown", tab(page, "Hoje"));
    await expect.poll(async () => (await box(bubble(page))).width).toBeGreaterThan(resting.width);
    await touch(page, "pointerup", tab(page, "Hoje"));
    await expect.poll(async () => (await box(bubble(page))).width).toBeCloseTo(resting.width, 0);
  });

  test("arrastar a bolha até outra aba navega até ela ao soltar", async ({ page }) => {
    await touch(page, "pointerdown", tab(page, "Hoje"));
    await touch(page, "pointermove", tab(page, "Em breve"));
    await touch(page, "pointermove", tab(page, "Navegar"));
    const target = await box(tab(page, "Navegar"));
    const dragging = await box(bubble(page));
    expect(dragging.x + dragging.width / 2).toBeCloseTo(target.x + target.width / 2, 0);
    await expect(page).toHaveURL(/#\/today$/);
    await touch(page, "pointerup", tab(page, "Navegar"));
    await expect(page).toHaveURL(/#\/browse$/);
    await expect(tab(page, "Navegar")).toHaveAttribute("aria-current", "page");
    expect((await box(bubble(page))).x).toBeCloseTo(target.x, 0);
  });

  test("tocar numa aba leva a bolha até ela", async ({ page }) => {
    await tab(page, "Entrada").tap();
    await expect(page).toHaveURL(/#\/inbox$/);
    expect((await box(bubble(page))).x).toBeCloseTo((await box(tab(page, "Entrada"))).x, 0);
  });
});
