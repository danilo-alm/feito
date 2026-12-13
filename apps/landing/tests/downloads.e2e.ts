import { expect, test } from "@playwright/test";

for (const width of [375, 768, 1024, 1440]) {
  test(`the other versions table fits without sideways scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt-BR/");
    await page.locator(".lp-others-tog").click();
    const table = page.locator(".lp-table-box");
    await expect(table).toBeVisible();

    const sideways = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".lp-table-box")!;
      const root = document.documentElement;
      return { table: box.scrollWidth - box.clientWidth, page: root.scrollWidth - root.clientWidth };
    });
    expect(sideways).toEqual({ table: 0, page: 0 });
  });
}
