import { expect } from "@playwright/test";
import { mockDesktop, test } from "./fixtures";

test.use({ storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:1421", localStorage: [] }] } });

test.describe("sistema em espanhol", () => {
  test.use({ locale: "es-MX" });

  test("a primeira abertura cria o espaço no idioma do sistema", async ({ page }) => {
    await mockDesktop(page, null);
    await page.goto("/#/today");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator("#onb-locale")).toHaveText("Español");
  });
});

test.describe("sistema em idioma não oferecido", () => {
  test.use({ locale: "sv-SE" });

  test("o primeiro acesso permite escolher o idioma quando o sistema não é compatível", async ({ page }) => {
    await mockDesktop(page, null);
    await page.goto("/#/today");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const language = page.locator("#onb-locale");
    await expect(language).toHaveText("English");
    await language.click();
    await expect(page.getByRole("option")).toHaveCount(10);
    await page.keyboard.press("Escape");
    await expect(language).toHaveText("English");
    await language.click();
    await page.getByRole("option", { name: "Italiano", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await expect(language).toHaveText("Italiano");
  });
});
