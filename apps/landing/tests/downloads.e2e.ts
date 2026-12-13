import { expect, github, release, RELEASES, test } from "./fixtures";

test("downloads stay greyed out until GitHub answers, then point at the latest stable release", async ({ page }) => {
  let answer!: () => void;
  await github(page, [release("v1.3.0-beta", true), release("v1.2.0", false)], new Promise<void>((resolve) => { answer = resolve; }));
  await page.goto("/pt-BR/");
  const mac = page.locator('[data-installer="mac-arm"]').first();

  await expect(page.locator("html")).toHaveAttribute("data-release", "loading");
  await expect(mac).toHaveAttribute("aria-disabled", "true");
  await expect(mac).toHaveAttribute("href", RELEASES);

  answer();
  await expect(page.locator("html")).toHaveAttribute("data-release", "ready");
  await expect(mac).toHaveAttribute("href", `${RELEASES}/download/v1.2.0/Feito-1.2.0-macos-arm64.dmg`);
  await expect(mac).not.toHaveAttribute("aria-disabled");
  await expect(page.locator(".lp-ver")).toContainText("Versão 1.2.0");
  // Instaladores que a release não tem saem da tabela; os que ficam trazem o SHA-256.
  await expect(page.locator('[data-installer-row="rpm-arm"]')).toBeHidden();
  await expect(page.locator('[data-installer-row="mac-arm"] [data-sha]')).toHaveText("ababab…abab");
});

test("with no stable release, downloads offer the latest beta", async ({ page }) => {
  await github(page, [release("v1.3.0-beta", true), release("v1.2.0-beta", true)]);
  await page.goto("/pt-BR/");
  await expect(page.locator('[data-installer="mac-intel"]').first())
    .toHaveAttribute("href", `${RELEASES}/download/v1.3.0-beta/Feito-1.3.0-beta-macos-x64.dmg`);
  await expect(page.locator(".lp-ver")).toContainText("Versão 1.3.0-beta");
});

test("when GitHub fails, downloads lead to the releases page and the error shows", async ({ page }) => {
  await github(page, 403);
  await page.goto("/pt-BR/");
  await expect(page.locator("html")).toHaveAttribute("data-release", "error");
  const mac = page.locator('[data-installer="mac-arm"]').first();
  await expect(mac).toHaveAttribute("href", RELEASES);
  await expect(mac).not.toHaveAttribute("aria-disabled");
  await expect(page.locator(".lp-ver")).toContainText("Não deu para consultar a última versão.");
  await page.locator("#baixar").scrollIntoViewIfNeeded();
  await expect(page.locator("[data-release-alert]")).toBeVisible();
  await expect(page.locator(".lp-others")).toBeHidden();
});

for (const width of [375, 768, 1024, 1440]) {
  test(`the other versions table fits without sideways scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt-BR/");
    await expect(page.locator("html")).toHaveAttribute("data-release", "ready");
    await page.locator(".lp-others-tog").click();
    await expect(page.locator(".lp-table-box")).toBeVisible();

    const sideways = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>(".lp-table-box")!;
      const root = document.documentElement;
      return { table: box.scrollWidth - box.clientWidth, page: root.scrollWidth - root.clientWidth };
    });
    expect(sideways).toEqual({ table: 0, page: 0 });
  });
}
