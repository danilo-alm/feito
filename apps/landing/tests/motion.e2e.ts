import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";

const x = async (locator: Locator) => (await locator.boundingBox())!.x;
const height = async (locator: Locator) => (await locator.boundingBox())!.height;

test("the style picker marker slides to the chosen face, and the look changes through a fade", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR/");
  const marker = page.locator(".lp-face .lp-slide-mark");
  const classic = page.getByRole("button", { name: "Clássica", exact: true });
  const start = await x(marker);

  await classic.click();
  await page.waitForTimeout(100);
  const middle = await x(marker);
  expect(middle).toBeGreaterThan(start);
  expect(middle).toBeLessThan(await x(classic));
  await expect(page.locator("html")).toHaveAttribute("data-face", "classic");
  await expect.poll(() => x(marker)).toBeCloseTo(await x(classic), 0);

  await page.getByRole("button", { name: /escuro/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "feito-dark");
});

test("FAQ answers unfold and fold, by pointer and by keyboard", async ({ page }) => {
  await page.goto("/pt-BR/");
  const question = page.locator(".lp-q").first();
  await question.scrollIntoViewIfNeeded();
  const closed = await height(question);

  const heightAnimations = () => question.evaluate((element) => element.getAnimations()
    .filter((animation) => (animation.effect as KeyframeEffect).getKeyframes().some((frame) => "height" in frame)).length);
  await question.locator("summary").click();
  expect(await heightAnimations()).toBe(1);
  await expect(question).toHaveJSProperty("open", true);
  await expect.poll(heightAnimations).toBe(0);
  expect(await height(question)).toBeGreaterThan(closed);

  await question.locator("summary").press("Enter");
  expect(await heightAnimations()).toBe(1);
  await expect(question).toHaveJSProperty("open", false);
  expect(await height(question)).toBe(closed);
});

test("with reduced motion, FAQ answers and the theme change at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pt-BR/");
  const question = page.locator(".lp-q").first();
  await question.scrollIntoViewIfNeeded();
  await question.locator("summary").click();
  await expect(question).toHaveJSProperty("open", true);
  expect(await question.evaluate((element) => element.getAnimations().length)).toBe(0);

  await page.getByRole("button", { name: /escuro/i }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "feito-dark");
});
