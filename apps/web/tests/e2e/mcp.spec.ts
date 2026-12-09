import { expect, test, openSettingsSection } from "./fixtures";

test("cria uma chave de acesso, usa a conta por MCP e revoga a chave", async ({ page, api, request, baseURL }) => {
  await page.goto("/settings");
  await openSettingsSection(page, "MCP");
  await expect(page.getByText(`${new URL(baseURL!).origin}/api/mcp`)).toBeVisible();
  await page.getByRole("button", { name: "Criar chave" }).click();
  const dialog = page.getByRole("dialog");
  // A chave é criada para um assistente, e o diálogo mostra só a configuração dele.
  await dialog.getByRole("radio", { name: /^Codex/ }).check();
  await dialog.getByLabel("Nome da chave").fill("teste");
  await dialog.getByRole("button", { name: "Criar chave" }).click();
  await expect(dialog.getByRole("heading", { name: "Chave criada para Codex" })).toBeVisible();
  const codex = dialog.getByLabel("Configuração do Codex", { exact: true });
  await expect(codex).toContainText("[mcp_servers.feito]");
  const secret = (await codex.textContent())!.match(/Bearer (feito_mcp_[\w-]{43})/)![1];
  await expect(dialog.getByText("claude mcp add")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Concluir" }).click();
  await expect(page.getByRole("button", { name: "Revogar Codex · teste" })).toBeVisible();

  const { id: taskId } = await api<{ id: string }>("POST", "/tasks", { title: "Consultada por MCP" });
  const call = () => request.post("/api/mcp", {
    headers: { Authorization: `Bearer ${secret}` },
    data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_task", arguments: { taskId } } },
  });
  expect(await (await call()).text()).toContain("Consultada por MCP");

  // O segredo só aparece ao criar.
  await page.reload();
  await expect(page.getByText("Último uso: Hoje")).toBeVisible();
  await expect(page.getByText(secret)).toHaveCount(0);
  await page.getByRole("button", { name: "Revogar Codex · teste" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revogar" }).click();
  await expect(page.getByRole("button", { name: "Revogar Codex · teste" })).toHaveCount(0);
  expect((await call()).status()).toBe(401);
});
