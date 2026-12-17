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
    const dialog = page.getByRole("dialog", { name: "Editar conexão" });
    // Primeiro o endereço, sozinho; a conta vem no passo seguinte, então nada some enquanto se digita.
    const address = dialog.getByLabel("Para onde o servidor foi?");
    await expect(dialog.getByText("Passo 1 de 2")).toBeVisible();
    await expect(address).toBeFocused();
    await expect(address).toHaveCSS("font-size", "14px");
    await expect(address).toHaveCSS("height", "36px");
    await expect(dialog.locator(".lbl").first()).toHaveCSS("font-size", "13px");
    await expect(dialog.locator(".ps-field").first()).toHaveCSS("row-gap", "6px");
    await expect(address).toHaveValue("feito.example");
    await page.screenshot({ path: `/tmp/feito-desktop-dialog-address-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
    await address.press("Enter");
    await expect(dialog.getByRole("status")).toHaveText(/^Feito .+ encontrado neste endereço$/);
    await expect(dialog.getByLabel("E-mail")).toHaveValue("ana@example.test");
    await expect(dialog.getByLabel("Senha", { exact: true })).toBeFocused();
    await expect(dialog.getByLabel("Senha", { exact: true })).toBeEmpty();
    await page.screenshot({ path: `/tmp/feito-desktop-dialog-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
    await dialog.getByLabel("Senha", { exact: true }).fill("senha sintética");
    await page.keyboard.press("Escape");
    await expect(edit).toBeFocused();
    await edit.click();
    await expect(address).toHaveValue("feito.example");
    await address.fill("novo.example");
    await address.press("Enter");
    await expect(dialog.getByText("Entre com a mesma conta. A cópia e a fila deste aparelho passam a sincronizar com o novo endereço.")).toBeVisible();
    await expect(dialog.getByLabel("Senha", { exact: true })).toBeEmpty();
    await dialog.getByLabel("Senha", { exact: true }).fill("nova senha sintética");
    await dialog.getByRole("button", { name: "Entrar em novo.example" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^novo\.example/ })).toBeVisible();
    await expect(row).toHaveCount(0);
    await page.screenshot({ path: `/tmp/feito-connections-${narrow ? "narrow" : "wide"}.png`, fullPage: true });
  });
}
