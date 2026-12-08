import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const width of [390, 1180]) {
  test(`uma letra aciona o menu da tarefa (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const title = "Verificar contrato";
    const { workspace } = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title } });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
    await page.goto("/#/inbox");
    const trigger = page.getByRole("button", { name: `Ações de “${title}”` });
    await trigger.click();
    const menu = page.getByRole("menu", { name: title });
    const edit = menu.getByRole("menuitem", { name: "Editar", exact: true });
    await expect(edit).toHaveAttribute("aria-keyshortcuts", "E");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(edit).toBeVisible();
    await page.keyboard.press("e");
    await expect(menu).toBeHidden();
    if (width < 600) await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
    else await expect(page.getByRole("textbox", { name: "Título da tarefa" })).toHaveValue(title);
  });
}

for (const viewport of [{ width: 768, height: 1024 }, { width: 1024, height: 1366 }, { width: 1366, height: 1024 }]) {
  test(`o perfil mostra o endereço do servidor (${viewport.width}×${viewport.height})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const address = "feito-servidor-de-testes-com-um-endereco-longo.espaco.example";
    const workspace = newPortugueseWorkspace();
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
      origin: `https://${address}`, user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
      confirmed: workspace, working: workspace, pending: [], cursor: 0,
    } } });
    await page.goto("/#/today");
    await page.getByRole("button", { name: /^Menu de / }).click();
    const profile = page.getByRole("menuitem", { name: "Perfil", exact: true });
    await expect(profile).toHaveAttribute("aria-keyshortcuts", "P");
    await page.keyboard.press("p");
    await expect(page.getByRole("heading", { name: "Perfil", exact: true })).toBeVisible();
    const server = page.getByText(address, { exact: true }).filter({ visible: true }).last();
    await expect(server).toBeVisible();
    await expect(server).toHaveAttribute("title", address);
    await expect(server).toHaveCSS("text-overflow", "ellipsis");
  });
}
