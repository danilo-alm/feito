import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test, openSettingsSection } from "./fixtures";

test("o acesso MCP começa desativado e a escolha permanece ao reabrir", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");
  await openSettingsSection(page, "MCP");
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
  await openSettingsSection(page, "MCP");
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

test("conecta o Claude ao servidor da conta e gerencia as chaves", async ({ page }) => {
  const workspace = newPortugueseWorkspace();
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
    origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
    confirmed: workspace, working: workspace, pending: [], cursor: 0,
  } } }, true);
  await page.goto("/#/settings");
  await openSettingsSection(page, "MCP");
  await page.getByRole("radio", { name: "Servidor" }).click();
  await expect(page.getByText("https://feito.example/api/mcp")).toBeVisible();

  const connect = page.getByRole("button", { name: "Conectar Claude Desktop", exact: true });
  const keys = page.getByRole("button", { name: "Revogar Claude Desktop" });
  await connect.click();
  // A primeira alteração falha na configuração do Claude, e a chave criada para ela sai junto.
  await expect(page.getByRole("alert")).toContainText("não foi alterado");
  await expect(keys).toHaveCount(0);
  await connect.click();
  await expect(page.getByText("Conectado. Se o Claude já estava aberto, reinicie-o.")).toBeVisible();
  await expect(keys).toHaveCount(1);
  await expect(page.getByText("feito_mcp_")).toHaveCount(0);

  await page.getByRole("radio", { name: "Este computador" }).click();
  await page.getByRole("switch", { name: "Permitir acesso por MCP" }).click();
  await expect(page.getByText("Conectado ao servidor feito.example. Conectar aqui substitui essa conexão.")).toBeVisible();
  await connect.click();
  await expect(page.getByRole("button", { name: "Desconectar Claude Desktop" })).toBeVisible();
  await page.getByRole("radio", { name: "Servidor" }).click();
  await expect(page.getByText("Conectado a este computador.")).toBeVisible();

  await page.getByRole("button", { name: "Criar chave" }).click();
  await page.getByLabel("Nome do assistente").fill("Notebook");
  await page.getByRole("dialog").getByRole("button", { name: "Criar chave" }).click();
  await expect(page.getByText("claude mcp add")).toContainText("https://feito.example/api/mcp");
  await expect(page.getByLabel("Configuração do Codex", { exact: true }))
    .toContainText('url = "https://feito.example/api/mcp"');
  await page.getByRole("button", { name: "Revogar Notebook" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Revogar" }).click();
  await expect(page.getByRole("button", { name: "Revogar Notebook" })).toHaveCount(0);
  await expect(page.getByText("claude mcp add")).toHaveCount(0);
  await expect(page.getByLabel("Configuração do Codex", { exact: true })).toHaveCount(0);
});

test("conecta o Codex ao computador e ao servidor com o mesmo botão", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const workspace = newPortugueseWorkspace();
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
    origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
    confirmed: workspace, working: workspace, pending: [], cursor: 0,
  } } }, true);
  await page.goto("/#/settings");
  await openSettingsSection(page, "MCP");

  const connect = page.getByRole("button", { name: "Conectar Codex", exact: true });
  const disconnect = page.getByRole("button", { name: "Desconectar Codex", exact: true });
  await page.getByRole("switch", { name: "Permitir acesso por MCP" }).click();
  await connect.click();
  await expect(disconnect).toBeVisible();
  await expect(page.getByText("Conectado. Reinicie o app do Codex ou abra uma nova sessão no terminal.")).toBeVisible();

  await page.getByRole("radio", { name: "Servidor" }).click();
  await connect.click();
  const key = page.getByRole("button", { name: "Revogar Codex", exact: true });
  await expect(key).toBeVisible();
  await expect(disconnect).toBeVisible();
  await disconnect.click();
  await expect(connect).toBeEnabled();
  await expect(key).toHaveCount(0);
});

test("explica que o acesso pelo servidor precisa de um espaço conectado", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");
  await openSettingsSection(page, "MCP");
  await page.getByRole("radio", { name: "Servidor" }).click();
  await expect(page.getByText("Abra um espaço conectado a um servidor Feito para usar esta opção.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Conectar Claude Desktop" })).toHaveCount(0);
});
