import { expect, test } from "@playwright/test";
import { starterTexts } from "@feito/core/product/starter-texts";
import german from "../../../../packages/ui/src/i18n/de.json" with { type: "json" };
import { signedOut } from "./local-notice";

test.use({ locale: "en-US", storageState: signedOut() });

test.describe("German browser", () => {
  test.use({ locale: "de-DE" });

  test("creates the workspace in the browser language", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await page.getByRole("button", { name: german["Usar neste navegador, sem conta"], exact: true }).click();
    await expect(page.getByRole("heading", { name: "Heute", level: 1 })).toBeVisible();
    await expect(page.getByText(starterTexts.de.welcome.title)).toBeVisible();
  });
});

test.describe("browser in an unsupported language", () => {
  test.use({ locale: "ja-JP" });

  test("asks for the language before creating the workspace", async ({ page, isMobile }) => {
    await page.goto("/sign-in");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByRole("button", { name: "Use in this browser without an account" }).click();
    const dialog = page.getByRole("dialog", { name: "Language" });
    await expect(dialog.getByRole("option")).toHaveCount(7);
    await expect(dialog.getByRole("option", { name: "English", exact: true })).toBeFocused();
    await page.screenshot({ path: `/tmp/feito-choose-language-${isMobile ? "mobile" : "desktop"}.png` });
    await dialog.getByRole("option", { name: "Français", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Aujourd’hui", level: 1 })).toBeVisible();
    await expect(page.getByText(starterTexts.fr.welcome.title)).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });

  test("closing the list creates the workspace in English", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Use in this browser without an account" }).click();
    await expect(page.getByRole("dialog", { name: "Language" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await expect(page.getByText(starterTexts.en.welcome.title)).toBeVisible();
  });
});

test("opens in English in an English browser and preserves an explicit language choice", async ({ page, isMobile }) => {
  await page.goto("/sign-in");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Sign in to Feito" })).toBeVisible();
  await page.getByRole("button", { name: "Use in this browser without an account" }).click();
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  await page.goto("/settings#aparencia");
  await expect(page.getByRole("button", { name: "Language", exact: true })).toContainText("English");
  await page.screenshot({ path: `/tmp/feito-default-english-web-${isMobile ? "mobile" : "desktop"}.png`, fullPage: true });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.screenshot({ path: `/tmp/feito-default-english-web-dark-${isMobile ? "mobile" : "desktop"}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await expect(page.getByRole("option", { name: "English", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
  await expect(page.getByRole("button", { name: "Idioma", exact: true })).toContainText("Português (Brasil)");
  await expect(page.getByRole("button", { name: "Idioma", exact: true })).toHaveAttribute("aria-busy", "false");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.getByRole("button", { name: "Idioma", exact: true })).toContainText("Português (Brasil)");
});
