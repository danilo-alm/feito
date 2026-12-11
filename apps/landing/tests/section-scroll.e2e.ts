import { expect, test } from "@playwright/test";

test("the demo link lands at the demo content even if the previous section grows", async ({ page }) => {
  await page.clock.install();
  await page.goto("/pt-BR/");
  // Measure where navigation lands independently of the frame's scroll-driven entrance.
  await page.addStyleTag({ content: ".lp-frame { animation: none !important; }" });
  const section = page.locator("#demo");
  const intro = section.locator("[data-section-start]");
  const start = await intro.evaluate((target) => target.getBoundingClientRect().top);

  await page.getByRole("link", { name: "Ver a demo", exact: true }).click();
  await expect(page).toHaveURL(/#demo$/);
  await expect(section.locator("iframe")).toBeAttached();
  await page.clock.runFor(200);
  const remaining = await intro.evaluate((target) => target.getBoundingClientRect().top);
  expect(remaining).toBeLessThan(start);
  expect(remaining).toBeGreaterThan(start / 2);

  await page.locator(".lp-trust").evaluate((trust) => { trust.style.paddingBottom = "500px"; });
  await page.clock.runFor(2300);
  await expect(section).toBeFocused();
  expect(await intro.evaluate((target) => target.getBoundingClientRect().top)).toBeCloseTo(72, 0);
  await expect(section.locator("[data-phase=ready]")).toBeVisible();
});

test("section navigation yields to the keyboard", async ({ page }) => {
  await page.clock.install();
  await page.goto("/pt-BR/");
  const link = page.getByRole("link", { name: "Recursos", exact: true });
  await link.click();
  await page.clock.runFor(120);
  await page.keyboard.press("Escape");
  const stopped = await page.evaluate(() => scrollY);
  expect(stopped).toBeGreaterThan(0);
  await page.clock.runFor(3000);
  expect(await page.evaluate(() => scrollY)).toBe(stopped);
  await expect(link).toBeFocused();
});

test("reduced motion navigates to the section immediately on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/demo.html?*", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto("/pt-BR/");
  await page.getByRole("link", { name: "Ver a demo", exact: true }).click();
  const section = page.locator("#demo");
  await expect(section).toBeFocused();
  const intro = section.locator("[data-section-start]");
  expect(await intro.evaluate((target) => target.getBoundingClientRect().top)).toBeCloseTo(72, 0);
});

test("menu links land each section right under the top bar", async ({ page }) => {
  await page.clock.install();
  await page.goto("/pt-BR/");
  const bar = await page.locator(".lp-nav").evaluate((nav) => nav.getBoundingClientRect().bottom);
  for (const [name, id] of [["Recursos", "recursos"], ["Privacidade", "privacidade"]] as const) {
    await page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
    await page.clock.runFor(3000);
    expect(await page.locator(`#${id}`).evaluate((section) => section.getBoundingClientRect().top)).toBeCloseTo(bar, 0);
  }
});

test("the demo fits a laptop window and keeps the wheel inside it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pt-BR/");
  await page.getByRole("link", { name: "Ver a demo", exact: true }).click();
  const frame = page.locator("#demo-app");
  await expect(frame).toHaveAttribute("data-phase", "ready");
  const box = await frame.boundingBox();
  expect(box!.y).toBeCloseTo(72, 0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(780);

  const before = await page.evaluate(() => scrollY);
  await page.mouse.move(box!.x + 120, box!.y + box!.height - 120);
  await page.mouse.wheel(0, 2000);
  await page.mouse.move(box!.x + 120, box!.y + 20);
  await page.mouse.wheel(0, -2000);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});
