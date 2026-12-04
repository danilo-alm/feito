import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("o acesso MCP começa desativado e a escolha permanece ao reabrir", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");
  await page.getByRole("tab", { name: "MCP" }).click();
  const access = page.getByRole("switch", { name: "Permitir acesso por MCP" });
  await expect(access).not.toBeChecked();
  await expect(page.getByText("mcpServers")).toHaveCount(0);

  await access.click();
  await expect(access).toBeChecked();
  await expect(page.getByText("mcpServers")).toContainText("/Applications/Feito.app/Contents/MacOS/feito-desktop");

  await page.reload();
  await expect(access).toBeChecked();
  await access.click();
  await expect(access).not.toBeChecked();
  await page.reload();
  await expect(access).not.toBeChecked();
});

test("conecta e desconecta o Claude e mostra quando a configuração não pode ser alterada", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");
  await page.getByRole("tab", { name: "MCP" }).click();
  await page.getByRole("switch", { name: "Permitir acesso por MCP" }).click();
  await expect(page.getByText("Não encontrado neste computador.")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Conectar Claude Code" })).toHaveCount(0);

  const connect = page.getByRole("button", { name: "Conectar Claude Desktop", exact: true });
  await connect.click();
  await expect(page.getByRole("alert")).toContainText("não foi alterado");
  await connect.click();
  await expect(page.getByText("Conectado. Se o Claude já estava aberto, reinicie-o.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Desconectar Claude Desktop" }).click();
  await expect(connect).toBeEnabled();
});
