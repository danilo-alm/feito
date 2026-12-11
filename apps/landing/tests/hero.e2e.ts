import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`the app preview starts below the hero divider at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt-BR/");
    const hero = page.locator(".lp-hero");
    const preview = page.locator(".lp-app-preview figure");

    for (const [face, value] of [["Aconchegante", "cozy"], ["Clássica", "classic"]]) {
      await page.getByRole("button", { name: face, exact: true }).click();
      // A troca passa por uma transição de página: mede depois que o estilo novo foi aplicado.
      await expect(page.locator("html")).toHaveAttribute("data-face", value);
      await expect(hero).toHaveCSS("border-bottom-width", "1px");
      const heroBox = await hero.boundingBox();
      const previewBox = await preview.boundingBox();
      expect(heroBox).not.toBeNull();
      expect(previewBox).not.toBeNull();
      expect(previewBox!.y - (heroBox!.y + heroBox!.height)).toBeGreaterThanOrEqual(24);
    }
  });
}

test("feature shots reveal with the scroll and stay still with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR/");
  const shot = page.locator(".lp-shot-crop").first();
  const placeAt = (top: number) => shot.evaluate((element, top) => {
    scrollTo({ top: scrollY + element.getBoundingClientRect().top - top, behavior: "instant" });
  }, top);

  await placeAt(880);
  await expect.poll(() => shot.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeLessThan(0.2);
  await placeAt(120);
  await expect.poll(() => shot.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await placeAt(880);
  await expect(shot).toHaveCSS("animation-name", "none");
  await expect(shot).toHaveCSS("opacity", "1");
});
