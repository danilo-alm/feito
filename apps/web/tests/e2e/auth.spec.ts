import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { login, usePortuguese } from "./fixtures";
import { ACCOUNTS_FILE } from "./global-setup";

test.describe("entrar", () => {
  test.skip(({ isMobile }) => isMobile, "Fluxo de conta coberto no desktop");

  test("recusa senha errada e exige trocar a senha provisória no primeiro acesso", async ({ page }) => {
    const { fresh } = JSON.parse(readFileSync(ACCOUNTS_FILE, "utf8"));
    await login(page, { email: fresh.email, password: `${fresh.password}-errada` });
    await expect(page.locator(".banner.error")).toHaveText("E-mail ou senha incorretos.");

    await login(page, fresh);
    await page.waitForURL("**/change-password");
    await expect(page.getByRole("heading", { name: "Defina sua senha" })).toBeVisible();
    const next = `${fresh.password}-definitiva`;
    await page.getByLabel("Senha provisória").fill(fresh.password);
    await page.getByLabel("Nova senha", { exact: true }).fill("abcd");
    await expect(page.getByText("Senha com 5 a 128 caracteres · 4.")).toHaveClass(/field-error/);
    await page.getByLabel("Nova senha", { exact: true }).fill(next);
    await page.getByLabel("Repita a nova senha").fill(next);
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await page.waitForURL("**/today");
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await expect(page.getByText("Welcome to Feito! Click the circle to complete me")).toBeVisible();
    await expect(page.getByRole("link", { name: /Getting to know Feito/ }).first()).toBeVisible();
    await usePortuguese(page);

    // Sair encerra a sessão e protege as telas.
    await page.goto("/settings#sync");
    await expect(page.getByRole("tab", { name: "Conta", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Sincronização", exact: true })).toContainText("Nenhuma alteração pendente.");
    await page.getByRole("button", { name: "Sair" }).click();
    await page.waitForURL("**/sign-in");
    await page.goto("/inbox");
    await page.waitForURL(/\/sign-in\?next=%2Finbox/);
    await login(page, { email: fresh.email, password: next }, page.url());
    await page.waitForURL("**/inbox");
    await expect(page.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  });
});
