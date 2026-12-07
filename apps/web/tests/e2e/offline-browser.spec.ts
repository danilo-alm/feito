import { openPortugueseLocalWorkspace, selectFeitoDark, openSettingsSection } from "./fixtures";
import type { Page } from "@playwright/test";
import { expect, freshTest as test } from "./fixtures";

test("reabre e grava no espaço sem conta sem rede depois da preparação", async ({ page, context, isMobile }) => {
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/account");
  const settings = page.getByRole("region", { name: "Acesso offline" });
  await expect(settings.getByRole("status")).toHaveText("Pronto para uso offline neste navegador.", { timeout: 25_000 });
  await page.goto("/settings");
  await openSettingsSection(page, "Aparência");
  await selectFeitoDark(page);

  const files = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("feito:static:"));
    return (await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => new URL(url).pathname)))).flat();
  });
  expect(files).toContainEqual(expect.stringMatching(/\/_next\/static\/[^/]+\/feito-shell\.html$/));
  expect(files.some((path) => path.startsWith("/api/") || path.startsWith("/shared/") || path === "/sign-in")).toBe(false);

  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  const navigation = await reopened.goto("/upcoming");
  expect(navigation?.fromServiceWorker()).toBe(true);
  await expect(reopened.getByRole("heading", { name: "Em breve", level: 1 })).toBeVisible();
  await expect(reopened.locator("html")).toHaveClass(/\bdark\b/);
  expect(await reopened.evaluate(() => fetch("/api/health/live").then(() => true, () => false))).toBe(false);

  const nav = reopened.getByRole("navigation", { name: isMobile ? "Navegação" : "Navegação principal", exact: true });
  await nav.getByRole("link", { name: /^Entrada/ }).click();
  await expect(reopened.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  if (isMobile) await reopened.locator("button[aria-label='Adicionar tarefa']").click();
  else await reopened.keyboard.press("q");
  const editor = reopened.getByRole("dialog", { name: "Adicionar tarefa" });
  const title = editor.getByLabel("Título da tarefa");
  await expect(title).toBeFocused();
  await title.fill("Enviar orçamento sem conexão");
  await title.press("Enter");
  await expect(reopened.getByText(/Tarefa adicionada/)).toBeVisible();
  await reopened.reload();
  const complete = reopened.getByRole("button", { name: /^Concluir “Enviar orçamento sem conexão”/ });
  await expect(complete).toBeVisible();

  await context.setOffline(false);
  await reopened.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("feito:static:"));
    await Promise.all(names.map((name) => caches.delete(name)));
  });
  await reopened.reload();
  await expect(complete).toBeVisible();
  await context.setOffline(true);
  await reopened.reload();
  await expect(complete).toBeVisible();

  if (isMobile) await nav.getByRole("link", { name: "Navegar" }).click();
  await reopened.getByRole("button", { name: "Novo projeto" }).click();
  const project = reopened.getByRole("dialog", { name: "Novo projeto" });
  await project.getByRole("textbox", { name: "Nome do projeto" }).fill("Planejamento offline");
  await project.getByRole("button", { name: "Criar projeto" }).click();
  await expect(reopened).toHaveURL(/\/projects\/[\da-f-]+$/);
  const deepLink = await context.newPage();
  const deepNavigation = await deepLink.goto(reopened.url());
  expect(deepNavigation?.fromServiceWorker()).toBe(true);
  await expect(deepLink.getByRole("heading", { name: "Planejamento offline", level: 1 })).toBeVisible();
});

test("atualiza só quando a pessoa pede, com uma única aba, e preserva os dados locais", async ({ page, context, request, isMobile }) => {
  test.skip(!process.env.FEITO_E2E_KEY && process.env.FEITO_E2E_LOCAL_SERVER !== "1", "A troca de versão usa o servidor HTTPS local dos testes.");
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  if (isMobile) await page.locator("button[aria-label='Adicionar tarefa']").click();
  else await page.keyboard.press("q");
  const title = page.getByRole("dialog", { name: "Adicionar tarefa" }).getByLabel("Título da tarefa");
  await title.fill("Salvar antes de atualizar");

  const settings = await context.newPage();
  await settings.goto("/account");
  const offline = settings.getByRole("region", { name: "Acesso offline" });
  await expect(offline.getByRole("status")).toHaveText("Pronto para uso offline neste navegador.", { timeout: 25_000 });
  const cached = (tab: Page) => tab.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith("feito:static:")).sort());
  const [accepted] = await cached(settings);
  expect((await request.post("/__e2e/worker-update?active=1")).status()).toBe(204);
  try {
    await offline.getByRole("button", { name: "Verificar atualização" }).click();
    await expect(offline.getByRole("status")).toHaveText("Atualização disponível.", { timeout: 25_000 });
    await expect(title).toHaveValue("Salvar antes de atualizar");
    await title.press("Enter");
    await expect(page.getByText(/Tarefa adicionada/)).toBeVisible();
    await page.close();
    await settings.close();

    // Fechar todas as abas não troca a versão.
    const reopened = await context.newPage();
    await reopened.goto("/inbox");
    const notice = reopened.getByRole("button", { name: "Nova versão disponível", exact: true });
    await expect(notice).toBeVisible({ timeout: 25_000 });
    // O espaço sem conta não tem bolinha de sincronização. Na de uma conta, ela só fica no canto, abaixo do aviso,
    // com a barra lateral recolhida em telas largas; no celular, ela fica no topo e o aviso não sobe.
    const [button, indicator] = await notice.evaluate((element) => {
      const sidebar = document.documentElement.dataset.sidebar;
      document.documentElement.dataset.sidebar = "collapsed";
      const dot = document.body.appendChild(Object.assign(document.createElement("button"), { className: "sync-status sync-corner" }));
      const boxes = [element, dot].map((node) => node.getBoundingClientRect().toJSON() as DOMRect);
      dot.remove();
      document.documentElement.dataset.sidebar = sidebar;
      return boxes;
    });
    expect(button.width).toBe(32);
    if (isMobile) {
      expect(indicator.width).toBe(0);
      expect(button.left).toBe(4);
    } else {
      expect(button.bottom).toBeLessThanOrEqual(indicator.top);
      expect(button.left + button.width / 2).toBe(indicator.left + indicator.width / 2);
    }
    await expect.poll(() => cached(reopened)).toEqual([accepted, `${accepted}-e2e`]);

    const other = await context.newPage();
    await other.goto("/today");
    await notice.click();
    const dialog = reopened.getByRole("dialog", { name: "Atualizar o Feito" });
    await expect(dialog).toContainText("Feche outras abas do Feito antes de prosseguir.");
    const confirm = dialog.getByRole("button", { name: "Atualizar", exact: true });
    await confirm.click();
    await expect(dialog.getByRole("alert")).toContainText("Ainda há outras abas ou janelas do Feito abertas.");
    await expect.poll(() => cached(reopened)).toEqual([accepted, `${accepted}-e2e`]);

    await other.close();
    await Promise.all([reopened.waitForEvent("load"), confirm.click()]);
    await expect.poll(() => cached(reopened)).toEqual([`${accepted}-e2e`]);
    const complete = reopened.getByRole("button", { name: /^Concluir “Salvar antes de atualizar”/ });
    await expect(complete).toBeVisible();
    await expect(notice).toBeHidden();

    await context.setOffline(true);
    await reopened.reload();
    await expect(complete).toBeVisible();
  } finally {
    expect((await request.post("/__e2e/worker-update?active=0")).status()).toBe(204);
  }
});
