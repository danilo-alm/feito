import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("mantém o diálogo e o rascunho enquanto outra tela carrega", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  await expect(page.getByRole("heading", { name: "Hoje", exact: true })).toBeVisible();
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(/\/(?:src\/settings\.tsx|assets\/settings-[^/]+\.js)(?:\?.*)?$/, async (route) => {
    requested.resolve();
    await release.promise;
    await route.continue();
  });
  await page.keyboard.press("q");
  const editor = page.getByRole("dialog", { name: "Adicionar tarefa", exact: true });
  const title = editor.getByLabel("Título da tarefa");
  await title.fill("Rascunho durante o carregamento");
  try {
    // O histórico pode mudar com um diálogo aberto, sem remontar o AppShell.
    await page.evaluate(() => { location.hash = "#/settings"; });
    await requested.promise;
    await expect(page.locator("main .skeleton").first()).toBeVisible();
    await expect(title).toHaveValue("Rascunho durante o carregamento");
    await expect(title).toBeFocused();
  } finally {
    release.resolve();
  }
  await expect(page.locator("main .settings")).toBeVisible();
  await expect(title).toHaveValue("Rascunho durante o carregamento");
  await expect(title).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Ajustes", exact: true })).toBeVisible();
});

test("permite sair de uma tela enquanto seu código ainda carrega", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  await expect(page.getByRole("heading", { name: "Hoje", exact: true })).toBeVisible();
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(/\/(?:src\/settings\.tsx|assets\/settings-[^/]+\.js)(?:\?.*)?$/, async (route) => {
    requested.resolve();
    await release.promise;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: /^Menu de/ }).click();
    await page.getByRole("menuitem", { name: "Ajustes" }).click();
    await requested.promise;
    await expect(page.locator("main").getByRole("status", { name: "Carregando", exact: true }).first()).toBeVisible();
    await page.getByRole("link", { name: "Hoje", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hoje", exact: true })).toBeVisible();
  } finally {
    release.resolve();
  }
  await page.getByRole("button", { name: /^Menu de/ }).click();
  await page.getByRole("menuitem", { name: "Ajustes" }).click();
  await expect(page.getByRole("heading", { name: "Ajustes", exact: true })).toBeVisible();
});
