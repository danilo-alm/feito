import { expect, type Locator } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.skip(({ userAgent }) => !userAgent?.includes("Macintosh"), "Gesto de navegação do macOS");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { __FEITO_HISTORY_SWIPE__: true }));
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  await page.locator(".side").getByRole("link", { name: "Entrada", exact: true }).click();
  await page.locator(".side").getByRole("link", { name: "Em breve", exact: true }).click();
  await expect(page).toHaveURL(/\/upcoming$/);
});

function wheel(target: Locator, deltaX: number, deltaY = 0) {
  return target.dispatchEvent("wheel", { deltaX, deltaY, bubbles: true, cancelable: true });
}

test("distingue a inércia de novos gestos sem mover o ponteiro", { tag: "@platform" }, async ({ page }) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1_000));
  await expect(page.locator("html")).toHaveCSS("overscroll-behavior-x", "none");
  const main = page.getByRole("main");
  const swipe = (deltaX: number) => main.evaluate((element, deltaX) => {
    const event = new WheelEvent("wheel", { deltaX, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, deltaX);
  const begin = () => page.evaluate(() => window.dispatchEvent(new Event("feito:history-swipe-start")));

  expect(await swipe(-120)).toBe(true);
  await expect(page).toHaveURL(/\/inbox$/);
  expect(await swipe(-120)).toBe(true);
  await expect(page).toHaveURL(/\/inbox$/);

  await begin();
  expect(await swipe(120)).toBe(true);
  await expect(page).toHaveURL(/\/upcoming$/);

  await begin();
  expect(await swipe(-120)).toBe(true);
  await expect(page).toHaveURL(/\/inbox$/);
  await begin();
  expect(await swipe(-120)).toBe(true);
  await expect(page).toHaveURL(/\/today$/);

  await begin();
  expect(await swipe(-120)).toBe(true);
  await expect(page).toHaveURL(/\/today$/);
});

for (const { width, colorScheme } of [{ width: 1180, colorScheme: "light" }, { width: 390, colorScheme: "dark" }] as const) {
  test(`só o conteúdo acompanha o gesto em ${width}px`, { tag: "@platform" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    const main = page.getByRole("main");
    const shell = () => main.evaluate((element) => ({
      content: element.getBoundingClientRect().x,
      sidebar: document.querySelector(".side")!.getBoundingClientRect().toJSON(),
      titlebar: document.querySelector(".tb")!.getBoundingClientRect().toJSON(),
    }));
    const before = await shell();

    await wheel(main, 0, 2);
    await wheel(main, -40);
    await expect.poll(async () => (await shell()).content).toBeGreaterThan(before.content);
    const during = await shell();
    expect(during.sidebar).toEqual(before.sidebar);
    expect(during.titlebar).toEqual(before.titlebar);
    await expect.poll(shell).toEqual(before);
    await expect(page).toHaveURL(/\/upcoming$/);

    await wheel(main, -120);
    await expect(page).toHaveURL(/\/inbox$/);
    await wheel(main, -120); // A inércia do mesmo gesto não deve voltar outra página.
    await expect.poll(shell).toEqual(before);
    await expect(page).toHaveURL(/\/inbox$/);
  });
}

test("avança com movimento reduzido e preserva a rolagem", { tag: "@platform" }, async ({ page }) => {
  await page.clock.install();
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  const main = page.getByRole("main");
  await wheel(main, 120);
  await expect(page).toHaveURL(/\/upcoming$/);
  expect(await main.evaluate((element) => getComputedStyle(element).transform)).toBe("none");

  await main.evaluate((element) => {
    const scroller = document.createElement("div");
    scroller.setAttribute("role", "region");
    scroller.setAttribute("aria-label", "Área com rolagem horizontal");
    scroller.style.cssText = "width:200px;height:100px;overflow:auto";
    const child = document.createElement("div");
    child.style.cssText = "width:400px;height:100px";
    scroller.append(child);
    element.append(scroller);
    scroller.scrollLeft = 150;
  });
  const scroll = main.getByRole("region", { name: "Área com rolagem horizontal" });
  // Separar as sequências de roda como o WebView faria após a inércia do primeiro gesto.
  await page.clock.runFor(200);
  await wheel(main, -15, 100);
  await wheel(main, -120);
  await page.clock.runFor(200);
  const bounds = await scroll.boundingBox();
  await page.mouse.move(bounds!.x + 20, bounds!.y + 20);
  await page.mouse.wheel(-120, 0);
  await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeLessThan(150);
  await expect(page).toHaveURL(/\/upcoming$/);
});
