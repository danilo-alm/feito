import { expect } from "@playwright/test";
import { newWorkspace } from "../../../desktop/src/data/local";
import { mockDesktop, test } from "./fixtures";

test.use({ storageState: { cookies: [], origins: [{ origin: "http://127.0.0.1:1421", localStorage: [{ name: "feito:onboarded", value: "1" }] }] } });

for (const narrow of [false, true]) {
  test(`idioma compartilhado em janela ${narrow ? "estreita" : "ampla"}`, async ({ page }) => {
    await page.setViewportSize({ width: narrow ? 390 : 1180, height: 844 });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newWorkspace() } }, false, undefined, true);
    await page.goto("/#/settings#idioma");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const picker = page.getByRole("button", { name: "Language", exact: true });
    await picker.click();
    await expect(page.getByRole("option", { name: "English", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("option", { name: "Português (Portugal)", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("option", { name: "Português (Brasil)", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await page.getByRole("button", { name: "Idioma", exact: true }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { name: "Language", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Language", exact: true })).toBeFocused();
    await expect(page.getByRole("button", { name: "Language", exact: true })).toContainText("English");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { name: narrow ? "General" : "Settings", level: 1, exact: true })).toBeVisible();
    await page.screenshot({ path: `/tmp/feito-language-${narrow ? "mobile" : "desktop"}.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.screenshot({ path: `/tmp/feito-language-dark-${narrow ? "mobile" : "desktop"}.png`, fullPage: true });
    await page.getByRole("button", { name: "Language", exact: true }).click();
    // Todos os idiomas aparecem com o próprio nome, na mesma lista.
    await expect(page.getByRole("option")).toHaveText([
      "Português (Brasil)", "Português (Portugal)", "English", "Español", "Français", "Italiano", "Deutsch", "日本語", "Polski", "简体中文",
    ]);
    await page.getByRole("option", { name: "Deutsch", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("heading", { name: "Sprache", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sprache", exact: true })).toContainText("Deutsch");
    await page.screenshot({ path: `/tmp/feito-language-de-dark-${narrow ? "mobile" : "desktop"}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await page.getByRole("button", { name: "Sprache", exact: true }).click();
    await page.getByRole("option", { name: "Español", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Idioma", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Idioma", exact: true }).click();
    await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByRole("heading", { name: "Idioma", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
