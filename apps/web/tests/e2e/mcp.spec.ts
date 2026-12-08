import { expect, test, openSettingsSection } from "./fixtures";

test("cria uma chave de acesso, usa a conta por MCP e revoga a chave", async ({ page, api, request, baseURL }) => {
  await page.goto("/settings");
  await openSettingsSection(page, "MCP");
  await expect(page.getByText(`${new URL(baseURL!).origin}/api/mcp`)).toBeVisible();
  await page.getByRole("button", { name: "Criar chave" }).click();
  await page.getByLabel("Nome do assistente").fill("Assistente de teste");
  await page.getByRole("dialog").getByRole("button", { name: "Criar chave" }).click();
  const secret = (await page.getByLabel("Chave de acesso", { exact: true }).textContent())!;
  expect(secret).toMatch(/^feito_mcp_[\w-]{43}$/);
  const codex = page.getByLabel("Configuração do Codex", { exact: true });
  await expect(codex).toContainText("[mcp_servers.feito]");
  await expect(codex).toContainText(`Authorization = "Bearer ${secret}"`);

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
  await page.getByRole("button", { name: "Revogar Assistente de teste" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revogar" }).click();
  await expect(page.getByRole("button", { name: "Revogar Assistente de teste" })).toHaveCount(0);
  expect((await call()).status()).toBe(401);
});
