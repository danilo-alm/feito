import { expect, test } from "@playwright/test";

test("the footer picker supports keyboard navigation and preserves the section", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR/#recursos");
  const picker = page.locator("#lp-lang");
  await expect(picker).toHaveText("Português (Brasil)");
  await picker.press("Enter");

  const list = page.getByRole("listbox", { name: "Idioma" });
  const current = list.getByRole("option", { name: "Português (Brasil)" });
  await expect(list.getByRole("option")).toHaveCount(2);
  await expect(current).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toBeFocused();
  await expect(picker).toHaveAttribute("aria-expanded", "false");

  await picker.press("Enter");
  await expect(current).toBeFocused();
  await page.keyboard.press("End");
  await expect(list.getByRole("option", { name: "English" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/#recursos$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => localStorage.getItem("feito-locale"))).toBe("en");
});

test("the app's language sheet opens on mobile and changes the landing language", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark", locale: "en",
  });
  try {
    await page.goto("/");
    await page.locator("#lp-lang").tap();
    const sheet = page.getByRole("dialog", { name: "Language" });
    await expect(sheet.getByRole("button", { name: "Close (Esc)" })).toBeVisible();
    await expect(sheet.getByRole("option", { name: "English" })).toHaveAttribute("aria-selected", "true");
    await sheet.getByRole("option", { name: "Português (Brasil)" }).tap();
    await expect(page).toHaveURL(/\/pt-BR\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  } finally {
    await page.close();
  }
});
