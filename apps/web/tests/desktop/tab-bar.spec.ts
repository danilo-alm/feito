import { expect, type Locator, type Page } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const tabs = (page: Page) => page.getByRole("navigation", { name: "Navegação" });
const tab = (page: Page, name: string) => tabs(page).getByRole("link", { name });
const indicator = (page: Page) => page.locator(".tab-indicator");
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

  test("o indicador fica sob a aba atual e não muda enquanto o dedo a segura", async ({ page }) => {
    await expect(tab(page, "Hoje")).toHaveAttribute("aria-current", "page");
    const resting = await box(indicator(page));
    expect(resting.x).toBeCloseTo((await box(tab(page, "Hoje"))).x, 0);
    for (const name of ["Hoje", "Navegar"]) {
      await touch(page, "pointerdown", tab(page, name));
      // Dois quadros bastam para o React aplicar o toque.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      expect(await box(indicator(page))).toEqual(resting);
      await touch(page, "pointerup", tab(page, name));
    }
  });

  test("arrastar o indicador até outra aba navega até ela ao soltar", async ({ page }) => {
    await touch(page, "pointerdown", tab(page, "Hoje"));
    await touch(page, "pointermove", tab(page, "Em breve"));
    await touch(page, "pointermove", tab(page, "Navegar"));
    const target = await box(tab(page, "Navegar"));
    const dragging = await box(indicator(page));
    expect(dragging.x + dragging.width / 2).toBeCloseTo(target.x + target.width / 2, 0);
    await expect(page).toHaveURL(/#\/today$/);
    await touch(page, "pointerup", tab(page, "Navegar"));
    await expect(page).toHaveURL(/#\/browse$/);
    await expect(tab(page, "Navegar")).toHaveAttribute("aria-current", "page");
    expect((await box(indicator(page))).x).toBeCloseTo(target.x, 0);
  });

  test("tocar numa aba leva o indicador até ela", async ({ page }) => {
    await tab(page, "Entrada").tap();
    await expect(page).toHaveURL(/#\/inbox$/);
    expect((await box(indicator(page))).x).toBeCloseTo((await box(tab(page, "Entrada"))).x, 0);
  });
});
