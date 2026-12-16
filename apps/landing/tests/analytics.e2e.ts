import { expect, test } from "./fixtures";

const WEB_APP = "https://app.getfeito.app/local";

test.beforeEach(async ({ page }) => {
  // O Umami de verdade só existe no servidor: aqui, um substituto guarda os eventos, e nenhum link sai da página.
  await page.addInitScript(() => {
    const events: unknown[] = [];
    Object.assign(window, { umamiEvents: events, umami: { track: (name: string, data?: unknown) => events.push(data ? [name, data] : [name]) } });
  });
  await page.route(/^https:\/\/(app\.getfeito\.app|github\.com)\//, (route) => route.fulfill({ body: "" }));
});

const events = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { umamiEvents: unknown[] }).umamiEvents);

test("Usar no navegador leva ao espaço sem conta e conta o clique com o lugar", async ({ page }) => {
  await page.goto("/pt-BR/");
  const web = page.getByRole("link", { name: "Usar no navegador" });
  await expect(web).toHaveAttribute("href", WEB_APP);
  await expect(page.getByRole("link", { name: "Use no navegador" })).toHaveAttribute("href", WEB_APP);

  await web.evaluate((link) => {
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    (link as HTMLElement).click();
  });
  expect(await events(page)).toEqual([["open_web", { place: "hero" }]]);

  await web.click();
  await expect(page).toHaveURL(WEB_APP);
});

test("instaladores, estilo e seções contam com identificadores fixos, cada seção uma vez", async ({ page }) => {
  await page.goto("/pt-BR/");
  await expect(page.locator("html")).toHaveAttribute("data-release", "ready");
  await page.locator(".lp-face [data-face-pick='classic']").click();
  await page.locator(".lp-hero-dl [data-installer='mac-arm']").first().evaluate((link) => {
    link.addEventListener("click", (event) => event.preventDefault(), { once: true });
    (link as HTMLElement).click();
  });
  await page.locator("#perguntas").scrollIntoViewIfNeeded();
  await page.locator("#perguntas").scrollIntoViewIfNeeded();

  await expect.poll(() => events(page)).toEqual(expect.arrayContaining([
    ["face_pick", { face: "classic" }],
    ["download", { installer: "mac-arm", place: "hero" }],
    ["section_view", { section: "perguntas" }],
  ]));
  const sections = (await events(page) as [string, { section?: string }][]).filter(([name, data]) => name === "section_view" && data.section === "perguntas");
  expect(sections).toHaveLength(1);
});
