import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test, openSettingsSection } from "./fixtures";
import { syncIndicator } from "../e2e/sync-indicator";

test("orienta a atualizar o app quando a versão do servidor é incompatível", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const workspace = newPortugueseWorkspace();
  await mockDesktop(page, { generation: 1, serverVersion: "999.0.0", value: { version: 1, active: "server", server: {
    origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
    confirmed: workspace, working: workspace, pending: [], cursor: 0,
  } } }, true);
  await page.goto("/#/today");
  await openSettingsSection(page, "Espaços de trabalho");
  await page.getByRole("button", { name: /^feito\.example/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Versão incompatível" })).toBeVisible();
  await expect(page.getByText(/O servidor usa o Feito 999\.0\.0, incompatível com a versão .* deste app\. Atualize este app para sincronizar/)).toBeVisible();
});

for (const narrow of [false, true]) {
  test(`pausa a sincronização e edita a conexão na página do servidor em janela ${narrow ? "estreita" : "ampla"}`, async ({ page }) => {
    if (narrow) await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: narrow ? "dark" : "light" });
    const workspace = newPortugueseWorkspace();
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
      origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
      confirmed: workspace, working: workspace, pending: [], cursor: 0,
    } } }, true);
    await page.goto("/#/settings");
    if (!narrow) {
      // Abas pelo teclado: End leva à última.
      await page.getByRole("tab", { name: "Aparência" }).focus();
      await page.keyboard.press("End");
      await expect(page.getByRole("tab").last()).toHaveAttribute("aria-selected", "true");
    }
    // Os espaços saíram dos Ajustes: abrem pelo menu do nome.
    await openSettingsSection(page, "Espaços de trabalho");
    const row = page.getByRole("button", { name: /^feito\.example/ });
    const back = page.getByRole("button", { name: "Espaços de trabalho", exact: true });
    await row.focus();
    await row.press("Enter");
    await expect(page.getByRole("heading", { name: "feito.example" })).toBeVisible();
    await expect(back).toBeFocused();
    await back.press("Enter");
    await expect(row).toBeFocused();
    await row.click();

    const edit = page.getByRole("button", { name: "Conexão Endereço, e-mail e senha" });
    const sync = page.getByRole("button", { name: "Sincronizar agora", exact: true });
    const syncing = page.getByRole("switch", { name: "Sincronizar" });
    await expect(sync).toBeEnabled();
    await expect(page.getByRole("button", { name: /^Sair da conta/ })).toBeVisible();
    await expect(syncing).toBeChecked();
    await syncing.focus();
    await syncing.press("Enter");
    await expect(syncing).not.toBeChecked();
    await expect(syncing).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "Sincronização pausada" })).toBeVisible();
    await expect(syncIndicator(page).dot).toHaveAttribute("data-sync", "paused");
    await expect(sync).toHaveCount(0);
    await page.screenshot({ path: `/tmp/feito-sync-paused-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
    await syncing.click();
    await expect(syncing).toBeChecked();
    await expect(syncIndicator(page).dot).toHaveAttribute("data-sync", "current");
    await expect(sync).toBeEnabled();
    await edit.click();
    const form = page.getByRole("form", { name: "Editar conexão" });
    await expect(page.getByRole("dialog", { name: "Editar conexão" })).toBeVisible();
    await expect(form.getByLabel("Endereço HTTPS do Feito")).toBeFocused();
    await expect(form.getByLabel("Endereço HTTPS do Feito")).toHaveCSS("font-size", "14px");
    await expect(form.getByLabel("Endereço HTTPS do Feito")).toHaveCSS("height", "36px");
    await expect(form.locator(".lbl").first()).toHaveCSS("font-size", "13px");
    await expect(form.locator(".ps-field").first()).toHaveCSS("row-gap", "6px");
    await expect(form.getByLabel("Endereço HTTPS do Feito")).toHaveValue("https://feito.example");
    await expect(form.getByLabel("E-mail")).toHaveValue("ana@example.test");
    await expect(form.getByLabel("Senha", { exact: true })).toBeEmpty();
    await page.screenshot({ path: `/tmp/feito-desktop-dialog-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
    await form.getByLabel("Senha", { exact: true }).fill("senha sintética");
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(edit).toBeFocused();
    await edit.click();
    await expect(form.getByLabel("Senha", { exact: true })).toBeEmpty();
    await form.getByLabel("Endereço HTTPS do Feito").fill("https://novo.example");
    await form.getByLabel("Senha", { exact: true }).fill("nova senha sintética");
    await form.getByRole("button", { name: "Salvar conexão" }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^novo\.example/ })).toBeVisible();
    await expect(row).toHaveCount(0);
    await page.screenshot({ path: `/tmp/feito-connections-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
  });
}
