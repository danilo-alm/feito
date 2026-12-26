import { expect } from "@playwright/test";
import { ids, mockAdministration, openAdministration, PASSWORD } from "./admin-server";
import { openAccountPage, test } from "./fixtures";

const GB = 1024 ** 3;
const row = (page: import("@playwright/test").Page, label: string) =>
  page.locator(".set-row").filter({ has: page.locator(".set-label", { hasText: label }) });

test("a administração abre pelo menu do nome, com a senha, em um menu lateral próprio", async ({ page }) => {
  await mockAdministration(page);
  await page.goto("/#/today");
  const mascot = page.locator(".mascot-walk");
  await expect(mascot).toHaveCount(1);
  await page.locator(".account-btn").click();
  await page.getByRole("menuitem", { name: "Administração" }).click();
  await expect(page.getByRole("heading", { name: "Confirme sua senha" })).toBeVisible();
  await expect(page.locator(".side")).toHaveCount(0);
  await expect(mascot).toHaveCount(0);

  const password = page.getByLabel("Senha de marina@example.org");
  await password.fill("outra");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Senha incorreta.");
  await password.fill(PASSWORD);
  await page.keyboard.press("Enter");

  const menu = page.getByRole("navigation", { name: "Administração" });
  await expect(menu).toContainText("tarefas.example.org");
  await expect(page.getByRole("heading", { name: "Contas", level: 1 })).toBeVisible();
  for (const section of ["Limites", "Histórico", "Instalação"]) {
    await menu.getByRole("link", { name: section }).click();
    await expect(page.getByRole("heading", { name: section, level: 1 })).toBeVisible();
    await expect(menu.getByRole("link", { name: section })).toHaveAttribute("aria-current", "page");
    await expect(mascot).toHaveCount(0);
  }
  await menu.getByRole("link", { name: "Voltar às tarefas" }).click();
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(menu).toHaveCount(0);
  await expect(mascot).toHaveCount(1);
});

test("quem não administra não vê a entrada nem as telas", async ({ page }) => {
  const state = await mockAdministration(page, { session: { admin: undefined } });
  await page.goto("/#/today");
  await page.locator(".account-btn").click();
  await expect(page.getByRole("menuitem", { name: /^Ajustes/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Administração" })).toHaveCount(0);
  expect(state.requests).toEqual([]);
});

test("filtra contas e convida com e sem e-mail", async ({ page }) => {
  const state = await mockAdministration(page);
  await openAdministration(page);
  const rows = page.locator(".adm-table tbody tr");
  await expect(rows).toHaveCount(6);
  await page.getByRole("searchbox", { name: "Buscar por e-mail" }).fill("RAFA");
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Buscar por e-mail" }).fill("");
  await page.getByRole("button", { name: "Mostrar" }).click();
  await page.getByRole("option", { name: "Perto do limite" }).click();
  await expect(rows).toHaveText([/beatriz@example.org/]);

  await page.getByRole("button", { name: "Convidar", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^E-mail/).fill("sem-arroba");
  await dialog.getByRole("button", { name: "Criar convite" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Confira o e-mail.");
  await dialog.getByLabel(/^E-mail/).fill("");
  await dialog.getByRole("button", { name: "Criar convite" }).click();
  await expect(page.getByRole("dialog", { name: "Convite criado" })).toContainText("Quem abrir primeiro cria a conta.");
  await expect(page.getByLabel("Link do convite", { exact: true })).toHaveText("https://tarefas.example.org/invite#W7XF-29KP-QM4T-HV8C-3RNJ-6YDA");
  expect(state.requests.findLast(({ path }) => path.endsWith("/invites"))?.body).toEqual({ email: null, groupId: ids.standard, days: 7 });
  await page.getByRole("button", { name: "Concluir" }).click();

  await page.getByRole("button", { name: "Cancelar" }).nth(1).click();
  await page.getByRole("dialog", { name: "Cancelar o convite de joana@example.org?" }).getByRole("button", { name: "Cancelar convite" }).click();
  await expect(page.getByText("joana@example.org")).toHaveCount(0);
});

test("muda limites, acesso e situação de uma conta", async ({ page }) => {
  const state = await mockAdministration(page);
  await openAdministration(page, `/admin/accounts/${ids.rafael}`);
  await expect(page.getByRole("heading", { name: "rafael@example.org" })).toBeVisible();
  await expect(page.getByText("Espaço total de 10 GB, em vez dos 5 GB do grupo.")).toBeVisible();

  await page.getByRole("button", { name: "Editar…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Anexos", exact: true }).click();
  await page.getByRole("option", { name: "Bloquear" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Anexos desligados e espaço total de 10 GB.")).toBeVisible();
  expect(state.overview.accounts.find(({ id }) => id === ids.rafael)?.overrides).toEqual({ attachments: false, storageBytes: 10 * GB });

  await page.getByRole("button", { name: "Gerar link…" }).click();
  await expect(page.getByLabel("Link de nova senha", { exact: true })).toContainText("https://tarefas.example.org/reset-password#");
  await page.getByRole("button", { name: "Concluir" }).click();

  await page.getByRole("button", { name: "Ver toda a atividade" }).click();
  const activity = page.getByRole("dialog", { name: "Atividade de rafael@example.org" });
  await expect(activity.getByText("1 a 8 de 11")).toBeVisible();
  await activity.getByRole("button", { name: "Próxima" }).click();
  await expect(activity.getByText("9 a 11 de 11")).toBeVisible();
  await expect(activity).toContainText("Convite aceito e conta criada");
  await expect(activity.getByRole("button", { name: "Próxima" })).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Desativar…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Desativar", exact: true }).click();
  await expect(row(page, "Redefinir senha").getByRole("button")).toBeDisabled();
  await page.getByRole("button", { name: "Reativar" }).click();
  await expect(row(page, "Redefinir senha").getByRole("button")).toBeEnabled();

  await page.getByRole("button", { name: "Excluir…" }).click();
  const remove = page.getByRole("button", { name: "Excluir conta" });
  await expect(remove).toBeDisabled();
  await page.getByLabel("Digite rafael@example.org para confirmar").fill("rafael@example.org");
  await remove.click();
  await expect(page.getByRole("heading", { name: "Contas", level: 1 })).toBeVisible();
  await expect(page.getByText("rafael@example.org")).toHaveCount(0);
});

test("a única conta que administra não pode sair nem ser excluída", async ({ page }) => {
  await mockAdministration(page);
  await openAdministration(page, `/admin/accounts/${ids.marina}`);
  await expect(page.getByRole("switch", { name: "Administra esta instalação" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Desativar…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Excluir…" })).toBeDisabled();
  await expect(page.getByText("Redefinir senha")).toHaveCount(0);
});

test("avisa antes de reduzir o espaço de quem já passou dele", async ({ page }) => {
  const state = await mockAdministration(page);
  const standard = () => state.overview.groups.find(({ id }) => id === ids.standard)!;
  await openAdministration(page, `/admin/limits/${ids.standard}`);
  const storage = page.getByRole("button", { name: "Espaço total" });
  await storage.click();
  await page.getByRole("option", { name: "2 GB" }).click();
  const warning = page.getByRole("dialog", { name: "Reduzir o espaço para 2 GB?" });
  await expect(warning.getByRole("listitem")).toHaveText([/beatriz@example.org/]);
  await expect(warning).toContainText("rafael@example.org tem uma exceção e não muda.");
  await warning.getByRole("button", { name: "Cancelar" }).click();
  expect(standard().storageBytes).toBe(5 * GB);
  await storage.click();
  await page.getByRole("option", { name: "10 GB" }).click();
  await expect.poll(() => standard().storageBytes).toBe(10 * GB);

  await page.getByRole("textbox", { name: "Nome do grupo" }).fill("Geral");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Geral" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excluir…" })).toBeDisabled();
});

test("a senha pedida de novo não descarta o que está sendo editado", async ({ page }) => {
  const state = await mockAdministration(page);
  await openAdministration(page, "/admin/limits");
  await page.getByRole("button", { name: "Novo grupo" }).click();
  await page.getByLabel("Nome", { exact: true }).fill("Convidados");
  state.unlocked = false;
  await page.getByRole("button", { name: "Criar grupo" }).click();
  const gate = page.getByRole("dialog", { name: "Confirme sua senha" });
  await gate.getByLabel("Senha de marina@example.org").fill(PASSWORD);
  await gate.getByRole("button", { name: "Abrir a administração" }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Convidados");
  await page.getByRole("button", { name: "Criar grupo" }).click();
  await expect(page.getByRole("link", { name: /^Convidados/ })).toBeVisible();
});

test("no histórico, busca por conta e filtra por ação", async ({ page }) => {
  await mockAdministration(page);
  await openAdministration(page, "/admin/history");
  await expect(page.getByRole("region", { name: "Hoje" })).toContainText("Convite sem e-mail criado");
  await expect(page.getByRole("region", { name: "12 de dezembro" })).toContainText("Espaço de rafael@example.org: de 5 GB para 10 GB");
  await page.getByRole("searchbox", { name: "Buscar por conta" }).fill("caio");
  await expect(page.locator(".adm-event")).toHaveText([/Convite de caio@example.org venceu/]);
  await page.getByRole("searchbox", { name: "Buscar por conta" }).fill("ninguém");
  await expect(page.getByText("Nada encontrado.")).toBeVisible();
});

test("mostra na instalação o que precisa de atenção", async ({ page }) => {
  const state = await mockAdministration(page);
  state.installation.storage = false;
  await openAdministration(page, "/admin/installation");
  await expect(page.getByText("1 item precisa de atenção.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Precisa de atenção" })).toBeVisible();
  await expect(row(page, "Armazenamento dos anexos")).toContainText("Sem resposta");
});

test("no celular, as seções são a primeira tela", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdministration(page);
  await openAdministration(page);
  await expect(page.getByRole("link", { name: /^Limites 3 grupos/ })).toBeVisible();
  await page.getByRole("link", { name: /^Contas/ }).click();
  await expect(page.getByRole("heading", { name: "Contas" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.getByRole("link", { name: /^otavio@example.org/ }).click();
  await expect(page.getByRole("heading", { name: "otavio@example.org" })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("avisa uma vez que a senha mudou por um link", async ({ page }) => {
  const state = await mockAdministration(page, { session: { admin: undefined, passwordNotice: { by: "marina@example.org", at: "2026-12-21T17:32:00.000Z" } } });
  await page.goto("/#/today");
  const notice = page.getByRole("dialog", { name: "Sua senha mudou" });
  await expect(notice).toContainText("Hoje, às 14:32, alguém escolheu uma nova senha para esta conta usando um link criado por marina@example.org.");
  await notice.getByRole("button", { name: "Fui eu" }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => state.requests.map(({ method }) => method)).toEqual(["DELETE"]);
});

test("com os anexos desligados, o espaço diz por quê e o botão de anexar some", async ({ page }) => {
  const limits = { attachments: false, storageBytes: null, fileBytes: null, mcp: true, publicLinks: true };
  await mockAdministration(page, { session: { limits }, storage: { allowed: false } });
  await page.goto("/#/today");
  await page.locator(".side-add").click();
  await expect(page.getByRole("dialog").getByPlaceholder("Descrição")).toBeVisible();
  await expect(page.getByRole("button", { name: "Anexar" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openAccountPage(page, "Espaços de trabalho");
  await expect(row(page, "Anexos desligados")).toContainText("O botão de anexar some das tarefas.");
});

test("perto do limite, o espaço avisa quanto resta", async ({ page }) => {
  await mockAdministration(page, { storage: { bytes: 4.9 * GB, count: 301, taskCount: 40, open: 4.9 * GB, limitBytes: 5 * GB } });
  await page.goto("/#/spaces");
  await expect(page.getByText("de 5 GB, em 301 anexos")).toBeVisible();
  await expect(page.getByText(/^Restam 10[23] MB\. Quando acabar/)).toBeVisible();
});
