import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { BrowserContext, Page } from "@playwright/test";
import { apiFor, expect, freshTest, type Api } from "./fixtures";
import { signedOut } from "./local-notice";

const run = promisify(execFile);
const secret = () => randomBytes(18).toString("base64url");
const address = (name: string) => `${name}-${randomUUID().slice(0, 8)}@feito.test`;
type Person = { email: string; password: string };

/** Cria a conta que administra como quem instala, pelo terminal do servidor, e entra com ela no contexto. */
async function administrator(context: BrowserContext, origin: string): Promise<Person> {
  const email = address("admin");
  const provisional = secret();
  await run(process.execPath, ["--conditions=react-server", "--import=tsx", "tests/e2e/create-account.ts", email], {
    env: { ...process.env, FEITO_E2E_PASSWORD: provisional },
  });
  await run(process.execPath, ["--conditions=react-server", "--import=tsx", "scripts/admin.ts", "account:grant-admin", "--email", email]);
  const password = secret();
  const api = apiFor(context.request, origin);
  // O servidor aceita poucas entradas por endereço; a suíte inteira divide esse limite.
  await api("POST", "/auth/login", { email, password: provisional });
  await api("POST", "/auth/password", { currentPassword: provisional, newPassword: password });
  await api("PATCH", "/preferences", { locale: "pt-BR" });
  return { email, password };
}

async function unlock(page: Page, { email, password }: Person) {
  await page.goto("/admin/accounts");
  // A senha errada não abre a administração nem encerra a sessão.
  await page.getByLabel(`Senha de ${email}`).fill("outra-senha");
  await page.getByRole("button", { name: "Abrir a administração" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Senha incorreta." })).toBeVisible();
  await page.getByLabel(`Senha de ${email}`).fill(password);
  await page.getByRole("button", { name: "Abrir a administração" }).click();
  await expect(page.getByRole("heading", { name: "Contas", level: 1 })).toBeVisible();
}

async function choosePassword(page: Page, password: string, submit: string) {
  await page.getByLabel("Nova senha", { exact: true }).fill(password);
  await page.getByLabel("Repita a nova senha").fill(password);
  await page.getByRole("button", { name: submit }).click();
}

freshTest.use({ actionTimeout: 10_000 });

const linkIn = async (page: Page, name: string) => (await page.getByLabel(name, { exact: true }).textContent())!;
const sessionOf = (api: Api) => api<{ admin?: boolean; limits: { attachments: boolean } }>("GET", "/auth/session");

freshTest("do convite à exclusão: quem administra convida, limita, redefine a senha e exclui", async ({ page, browser, baseURL }, info) => {
  // Cada execução gasta sete das trinta entradas que o servidor aceita por endereço. A largura de celular é
  // conferida em tests/desktop/administration.spec.ts.
  freshTest.skip(info.project.name !== "desktop", "O fluxo com o servidor roda em um perfil.");
  freshTest.setTimeout(120_000);
  const origin = new URL(baseURL!).origin;
  const admin = await administrator(page.context(), origin);
  const guest: Person = { email: address("convidado"), password: secret() };
  await unlock(page, admin);

  await page.getByRole("button", { name: /^Convidar/ }).click();
  await page.getByRole("button", { name: "Criar convite" }).click();
  const invitation = await linkIn(page, "Link do convite");
  expect(invitation.startsWith(`${origin}/invite#`)).toBe(true);
  await page.getByRole("button", { name: "Concluir" }).click();

  // Outra pessoa, em outro navegador, abre o convite e escolhe e-mail e senha.
  const theirs = await browser.newContext({ baseURL, storageState: signedOut({ "feito:locale": "pt-BR" }), locale: "pt-BR", reducedMotion: "reduce" });
  await theirs.addInitScript(() => localStorage.setItem("feito:onboarded", "1"));
  const other = await theirs.newPage();
  const otherApi = apiFor(theirs.request, origin);
  await other.goto(invitation);
  await expect(other.getByRole("heading", { name: "Crie sua conta" })).toBeVisible();
  await expect(other.getByText(`Convite de ${admin.email}`)).toBeVisible();
  await other.getByLabel("E-mail").fill(guest.email);
  await choosePassword(other, guest.password, "Criar conta e entrar");
  await expect(other).toHaveURL(/\/today$/);
  expect(await sessionOf(otherApi)).toMatchObject({ admin: false, limits: { attachments: true } });
  // O primeiro acesso, que define o idioma, tem teste próprio.
  await otherApi("PATCH", "/preferences", { locale: "pt-BR" });

  // O link só vale uma vez.
  const late = await theirs.newPage();
  await late.goto(invitation);
  await expect(late.getByRole("heading", { name: "Este link não vale mais" })).toBeVisible();
  await late.close();

  // Quem não administra não abre o painel nem as rotas dele.
  await other.goto("/admin/accounts");
  await expect(other.getByText("Esta conta não administra a instalação.").or(other.getByRole("heading", { name: "Confirme sua senha" }))).toBeVisible();
  expect((await theirs.request.get("/api/v1/admin/overview")).status()).toBe(403);

  // Uma exceção bloqueia os anexos só desta conta.
  await page.reload();
  await page.getByRole("link", { name: new RegExp(`^${guest.email}`) }).click();
  await expect(page.getByRole("heading", { name: guest.email })).toBeVisible();
  await page.getByRole("button", { name: "Editar…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Anexos", exact: true }).click();
  await page.getByRole("option", { name: "Bloquear" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await sessionOf(otherApi)).limits.attachments).toBe(false);

  // A nova senha chega por um link, encerra as sessões e avisa no acesso seguinte.
  await page.getByRole("button", { name: "Gerar link…" }).click();
  const reset = await linkIn(page, "Link de nova senha");
  await page.getByRole("button", { name: "Concluir" }).click();
  guest.password = secret();
  await other.goto(reset);
  await expect(other.getByRole("heading", { name: "Escolha uma nova senha" })).toBeVisible();
  await choosePassword(other, guest.password, "Salvar e entrar");
  const notice = other.getByRole("dialog", { name: "Sua senha mudou" });
  await expect(notice).toContainText(admin.email);
  await notice.getByRole("button", { name: "Fui eu" }).click();
  await expect(notice).toHaveCount(0);
  await other.reload();
  await expect(other.locator("#conteudo, main").first()).toBeVisible();
  await expect(notice).toHaveCount(0);

  // Excluir encerra o acesso de verdade.
  await page.getByRole("button", { name: "Excluir…" }).click();
  await page.getByLabel(`Digite ${guest.email} para confirmar`).fill(guest.email);
  await page.getByRole("button", { name: "Excluir conta" }).click();
  await expect(page.getByRole("heading", { name: "Contas", level: 1 })).toBeVisible();
  await expect(page.getByText(guest.email)).toHaveCount(0);
  expect((await theirs.request.get("/api/v1/auth/session")).status()).toBe(401);
  await theirs.close();

  await page.goto("/admin/history");
  await page.getByRole("searchbox", { name: "Buscar por conta" }).fill(guest.email);
  await expect(page.locator(".adm-event").filter({ hasText: "excluída" })).toBeVisible();
  await page.goto("/admin/installation");
  await expect(page.getByText("Garage, respondendo.")).toBeVisible();
});
