import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("os Ajustes mostram as licenças de terceiros e permitem tentar de novo", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.route("**/third-party-licenses.txt", (route) => route.abort(), { times: 1 });
  await page.goto("/#/settings");
  const trigger = page.getByRole("button", { name: "Licenças" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Licenças de terceiros" });
  await expect(dialog.getByRole("alert")).toHaveText("Não foi possível carregar as licenças.");
  await dialog.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(dialog.getByRole("region", { name: "Licenças de terceiros" })).toContainText("Tabler Icons");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
