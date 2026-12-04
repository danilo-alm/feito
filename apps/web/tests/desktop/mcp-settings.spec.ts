import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("o acesso MCP começa desativado e a escolha permanece ao reabrir", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");
  await page.getByRole("tab", { name: "MCP" }).click();
  const access = page.getByRole("switch", { name: "Permitir acesso por MCP" });
  await expect(access).not.toBeChecked();
  await expect(page.getByText("claude mcp add")).toHaveCount(0);

  await access.click();
  await expect(access).toBeChecked();
  await expect(page.getByText("claude mcp add")).toContainText('-- "/Applications/Feito.app/Contents/MacOS/feito-desktop" --mcp');

  await page.reload();
  await expect(access).toBeChecked();
  await access.click();
  await expect(access).not.toBeChecked();
  await page.reload();
  await expect(access).not.toBeChecked();
});
