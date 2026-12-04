import { expect } from "@playwright/test";
import { mockDesktop, test } from "./fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("sistema em espanhol", () => {
  test.use({ locale: "es-MX" });

  test("a primeira abertura cria o espaço no idioma do sistema", async ({ page }) => {
    await mockDesktop(page, null);
    await page.goto("/#/today");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { name: "Hoy", level: 1 })).toBeVisible();
  });
});

test.describe("sistema em idioma não oferecido", () => {
  test.use({ locale: "ja-JP" });

  test("a criação do espaço local pergunta o idioma", async ({ page }) => {
    await mockDesktop(page, null);
    await page.goto("/");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Language" });
    await expect(dialog.getByRole("option")).toHaveCount(7);
    await page.screenshot({ path: "/tmp/feito-first-language-desktop.png" });
    await dialog.getByRole("option", { name: "Italiano", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "it");
    await expect(page.getByRole("heading", { name: "Oggi", level: 1 })).toBeVisible();
  });

  test("fechar a lista cria o espaço em inglês", async ({ page }) => {
    await mockDesktop(page, null);
    await page.goto("/");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("dialog", { name: "Language" }).getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});
