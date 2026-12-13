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

test("feature shots reveal once and stay still with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR/");
  const shot = page.locator(".lp-shot-crop").first();
  const opacity = () => shot.evaluate((element) => Number(getComputedStyle(element).opacity));
  const placeAt = (top: number) => shot.evaluate((element, top) => {
    scrollTo({ top: scrollY + element.getBoundingClientRect().top - top, behavior: "instant" });
  }, top);

  await placeAt(1200);
  expect(await opacity()).toBeLessThan(0.2);
  await placeAt(120);
  await expect.poll(opacity).toBe(1);
  // Voltar acima da foto não desfaz a entrada.
  await placeAt(1200);
  await page.waitForTimeout(100);
  expect(await opacity()).toBe(1);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await placeAt(1200);
  await expect(shot).toHaveCSS("animation-name", "none");
  await expect(shot).toHaveCSS("opacity", "1");
});
