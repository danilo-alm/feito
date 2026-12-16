import { readFileSync } from "node:fs";
import { expect, freshTest as test, login, openAccountMenu, row } from "./fixtures";
import { ACCOUNTS_FILE, workerAccount } from "./global-setup";
import { signedOut } from "./local-notice";

test.describe("entrada direta no espaço sem conta", () => {
  test.use({ storageState: signedOut() });

  test("abre o espaço sem passar pelo login e volta a ele depois", async ({ page, isMobile }) => {
    await page.goto("/local");
    await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);

    if (isMobile) await page.locator("button[aria-label='Adicionar tarefa']").click();
    else await page.keyboard.press("q");
    const quickAdd = page.getByRole("dialog", { name: "Adicionar tarefa" });
    await quickAdd.getByLabel("Título da tarefa").fill("Guardada neste navegador");
    await quickAdd.getByLabel("Título da tarefa").press("Enter");
    await expect(page.getByText(/Tarefa adicionada/)).toBeVisible();

    // Voltar pelo mesmo link reabre o espaço que já existe, com as tarefas dele.
    await page.goto("/local");
    await expect(page).toHaveURL(/\/today$/);
    await page.goto("/inbox");
    await expect(row(page, "Guardada neste navegador")).toBeVisible();
    await openAccountMenu(page);
    await expect(page.getByRole("menuitem").first()).toHaveText(/Espaço sem conta/);
  });
});

test("com uma conta aberta, segue para a conta em vez de criar um espaço sem conta", async ({ page }, info) => {
  const { active } = JSON.parse(readFileSync(ACCOUNTS_FILE, "utf8"));
  await login(page, active[workerAccount(info)]);
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();

  await page.goto("/local");
  await expect(page).toHaveURL(/\/today$/);
  // O menu da conta só existe depois que a tela da conta monta (botão no desktop, aba Navegar no celular).
  await expect(page.locator(".account-btn:visible, .tabbar a[href$='/browse']:visible").first()).toBeVisible();
  await openAccountMenu(page);
  await expect(page.getByRole("menuitem").first()).not.toHaveText(/Espaço sem conta/);
});
