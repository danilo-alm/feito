import { expect, freshTest as test } from "./fixtures";
import { newWorkspace } from "@feito/core/product/local-executor";
import type { AttachmentStorage } from "@feito/core/types";

test("edita o acesso num diálogo e abre outra instalação sem enviar credenciais", async ({ page, isMobile }) => {
  const user = { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" };
  const workspace = newWorkspace();
  workspace.preferences.locale = "pt-BR";
  const logins: unknown[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/product-events") return route.abort();
    if (path === "/api/v1/storage") {
      return route.fulfill({ json: {
        bytes: 0, count: 0, taskCount: 0,
        open: 0, completed: 0, archived: 0, measuring: 0,
        largest: [], retentionDays: null, limitBytes: null, allowed: true,
      } satisfies AttachmentStorage });
    }
    if (path === "/api/v1/auth/login") logins.push(route.request().postDataJSON());
    return route.fulfill({ json: path === "/api/v1/desktop-sync"
      ? { user, cursor: 0, workspace }
      : { user, mustChangePassword: false } });
  });
  await page.goto("/account");
  const edit = page.getByRole("button", { name: "Conexão Endereço, e-mail e senha" });
  await expect(edit).toBeVisible();
  await expect(page.getByRole("button", { name: "Sincronizar agora", exact: true })).toHaveText("Agora");
  const host = new URL(page.url()).host;
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Editar conexão" });
  const address = dialog.getByLabel("Para onde o servidor foi?");
  await expect(dialog).toBeVisible();
  await expect(address).toHaveValue(host);
  await page.screenshot({ path: `/tmp/feito-web-connection-address-${isMobile ? "narrow" : "wide"}.png`, fullPage: true });
  await dialog.getByRole("button", { name: "Continuar" }).click();
  await expect(dialog.getByLabel("E-mail")).toHaveCSS("font-size", "14px");
  await expect(dialog.getByLabel("E-mail")).toHaveCSS("height", "36px");
  await expect(dialog.locator(".lbl").first()).toHaveCSS("font-size", "13px");
  await expect(dialog.locator(".ps-field").first()).toHaveCSS("row-gap", "6px");
  await expect(dialog.getByLabel("E-mail")).toHaveValue(user.email);
  await expect(dialog.getByLabel("Senha", { exact: true })).toBeEmpty();
  await page.screenshot({ path: `/tmp/feito-web-connection-${isMobile ? "narrow" : "wide"}.png`, fullPage: true });
  await dialog.getByLabel("Senha", { exact: true }).fill("senha sintética");
  await dialog.getByRole("button", { name: `Entrar em ${host}` }).click();
  await expect(dialog).toHaveCount(0);
  expect(logins).toEqual([{ email: user.email, password: "senha sintética" }]);
  await edit.click();
  await expect(address).toHaveValue(host);
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  await edit.click();
  // Outro endereço é outra instalação: o Feito abre esse endereço em vez de pedir a senha aqui.
  await address.fill("outro.example");
  await address.press("Enter");
  await expect(dialog.getByText("outro.example é outro servidor.", { exact: false })).toBeVisible();
  await expect(dialog.getByLabel("Senha", { exact: true })).toHaveCount(0);
  await page.route("https://outro.example/**", (route) => route.fulfill({ contentType: "text/html", body: "Outro servidor" }));
  await dialog.getByRole("button", { name: "Abrir outro.example" }).click();
  await expect(page).toHaveURL("https://outro.example/sign-in?next=%2Faccount");
  expect(logins).toHaveLength(1);
});
