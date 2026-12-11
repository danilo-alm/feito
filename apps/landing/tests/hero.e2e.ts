import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`the app preview starts below the hero divider at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt-BR/");
    const hero = page.locator(".lp-hero");
    const preview = page.locator(".lp-app-preview figure");

    for (const face of ["Aconchegante", "Clássica"]) {
      await page.getByRole("button", { name: face, exact: true }).click();
      await expect(hero).toHaveCSS("border-bottom-width", "1px");
      const heroBox = await hero.boundingBox();
      const previewBox = await preview.boundingBox();
      expect(heroBox).not.toBeNull();
      expect(previewBox).not.toBeNull();
      expect(previewBox!.y - (heroBox!.y + heroBox!.height)).toBeGreaterThanOrEqual(24);
    }
  });
}
