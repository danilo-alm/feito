import { expect, test, type Locator } from "@playwright/test";

const position = (track: Locator) => track.locator(".mascot-pos").evaluate(({ style }) => ({
  x: Number.parseFloat(style.getPropertyValue("--mascot-x")),
  y: Number.parseFloat(style.getPropertyValue("--mascot-y")),
}));

for (const mobile of [false, true]) {
  test.describe(mobile ? "touch" : "mouse", () => {
    test.use(mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" }
      : { viewport: { width: 1440, height: 900 }, colorScheme: "light" });

    test("the hero mascot waits, walks, and bounces off the side when thrown", async ({ page }) => {
      await page.clock.install();
      await page.addInitScript(() => { Math.random = () => 0.5; });
      await page.goto("/pt-BR/");
      const track = page.locator(".lp-lane-track");
      const mascot = track.getByRole("button", { name: "Cutucar o mascote" });
      const pose = mascot.locator(".mascot");
      await expect(pose).toHaveClass(/mc-idle/);
      const initial = await position(track);
      await page.clock.runFor(1000);
      expect(await position(track)).toEqual(initial);

      await mascot.scrollIntoViewIfNeeded();
      const box = (await mascot.boundingBox())!;
      const lane = (await track.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const edge = lane.x + lane.width - box.width / 2;
      const session = mobile ? await page.context().newCDPSession(page) : null;
      if (session) {
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
      }
      for (const [moveX, moveY] of [[edge - 45, y - 90], [edge - 7, y - 110]]) {
        await page.clock.runFor(24);
        if (session) {
          await session.send("Input.dispatchTouchEvent", {
            type: "touchMove", touchPoints: [{ x: moveX, y: moveY }],
          });
        } else {
          await page.mouse.move(moveX, moveY);
        }
      }
      await page.clock.runFor(16);
      await expect(pose).toHaveClass(/mc-held/);
      if (session) {
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.mouse.up();
      }
      await page.clock.runFor(24);
      await expect(pose).toHaveClass(/mc-fall/);
      const rebound = await position(track);
      expect(rebound.x).toBeGreaterThan(lane.width - box.width - 20);
      await page.clock.runFor(80);
      expect((await position(track)).x).toBeLessThan(rebound.x);
      await page.clock.runFor(850);
      expect((await position(track)).y).toBe(0);

      await page.getByRole("button", { name: "Pausar o mascote" }).click();
      const paused = await position(track);
      await expect(pose).toHaveClass(/mc-idle/);
      await page.clock.runFor(5000);
      expect(await position(track)).toEqual(paused);

      await page.getByRole("button", { name: "Soltar o mascote" }).click();
      await page.clock.runFor(4300);
      await expect(pose).toHaveClass(/mc-walk/);
      await expect(mascot).toBeEnabled();
    });
  });
}

test("reduced motion keeps the mascot still and allows keyboard interaction", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.goto("/", { waitUntil: "load" });
  const track = page.locator(".lp-lane-track");
  const mascot = track.getByRole("button", { name: "Poke the mascot" });
  await expect(page.getByRole("button", { name: "Pause the mascot" })).toBeHidden();
  const initial = await position(track);
  await page.clock.runFor(6000);
  expect(await position(track)).toEqual(initial);
  await mascot.press("Enter");
  await expect(mascot.locator(".mascot")).toHaveClass(/mc-poke/);
  await expect(page.getByRole("button", { name: "Classic", exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Classic", exact: true }).first().click();
  await expect(mascot).toBeHidden();
});
