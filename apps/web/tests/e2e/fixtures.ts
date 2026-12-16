import { test as base, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { sessionFile, workerAccount } from "./global-setup";

type Account = { email: string; password: string };
export type Api = <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;

export async function login(page: Page, account: Account, path = "/sign-in") {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Entrar no Feito" })).toBeVisible();
  await page.getByLabel("E-mail").fill(account.email);
  await page.getByLabel("Senha", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Entrar" }).click();
}

export function apiFor(request: APIRequestContext, origin: string): Api {
  return async (method, path, body) => {
    const response = await request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: origin, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      data: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok()) throw new Error(`${method} ${path} → ${response.status()} ${await response.text()}`);
    return (response.status() === 204 ? undefined : await response.json()) as never;
  };
}

/** Sem sessão, para fluxos de entrada. O primeiro acesso tem teste próprio; nos demais, o aparelho já passou por ele. */
export const freshTest = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => localStorage.setItem("feito:onboarded", "1"));
    await use(context);
  },
});

/** Cada worker dos perfis desktop e celular usa uma sessão própria, preparada no setup global. */
export const test = freshTest.extend<{ api: Api }>({
  storageState: async ({}, use, testInfo) => use(sessionFile(workerAccount(testInfo))),
  api: async ({ page, baseURL }, use) => use(apiFor(page.request, new URL(baseURL!).origin)),
});

export { expect };

export async function finishOnboarding(page: Page, labels: { name: string; next: string; classic: string; finish: string }) {
  const card = page.locator(".onb-card");
  const next = card.getByRole("button", { name: labels.next, exact: true });
  await next.click();
  await card.getByLabel(labels.name, { exact: true }).fill("Ana");
  await next.click();
  await card.getByRole("button", { name: new RegExp(`^${labels.classic}`) }).click();
  await next.click();
  await card.getByRole("button", { name: labels.finish, exact: true }).click();
}

type ProjectSeed = { id: string; sections: Record<string, string>; tasks: Record<string, { id: string }> };

/** Cria um projeto isolado com seções e tarefas no formato dos dados de exemplo do design. */
export async function seedProject(api: Api, name: string): Promise<ProjectSeed> {
  const project = await api<{ id: string }>("POST", "/projects", { name });
  const sections: Record<string, string> = {};
  for (const section of ["Planejar", "Comprar", "Resolver"]) {
    sections[section] = (await api<{ id: string }>("POST", `/projects/${project.id}/sections`, { name: section })).id;
  }
  const tasks: Record<string, { id: string }> = {};
  const add = async (title: string, fields: Record<string, unknown>) => {
    tasks[title] = await api<{ id: string }>("POST", "/tasks", { title, projectId: project.id, ...fields });
    return tasks[title];
  };
  await add("Medir a parede da sala", { description: "Largura para a estante nova", priority: 3 });
  await add("Definir orçamento da reforma", { sectionId: sections.Planejar, priority: 1, description: "Teto de R$ 8 mil" });
  const color = await add("Escolher a cor da pintura do quarto", { sectionId: sections.Planejar, priority: 2 });
  tasks["Pedir amostras na loja"] = await api<{ id: string }>("POST", "/tasks", { title: "Pedir amostras na loja", parentId: color.id });
  await add("Listar móveis para doação", { sectionId: sections.Planejar });
  await add("Lâmpadas para o corredor", { sectionId: sections.Comprar });
  await add("Kit de ferramentas", { sectionId: sections.Comprar, description: "Furadeira, buchas e nível" });
  await add("Ligar para o eletricista", { sectionId: sections.Resolver, priority: 1 });
  return { id: project.id, sections, tasks };
}

type PageTask = { id: string; title: string; sectionId: string | null; parentId: string | null; childIds: string[] };
export async function projectState(api: Api, id: string) {
  const page = await api<{ groups: { sectionId: string | null; rootIds: string[] }[]; tasks: PageTask[] }>("GET", `/projects/${id}`);
  const byTitle = Object.fromEntries(page.tasks.map((task) => [task.title, task]));
  const order = (sectionId: string | null) =>
    (page.groups.find((group) => group.sectionId === sectionId)?.rootIds ?? []).map((taskId) => page.tasks.find((task) => task.id === taskId)!.title);
  return { byTitle, order };
}

export function row(page: Page, title: string) {
  return page.locator("[data-task-id]", { has: page.locator(".t-title", { hasText: new RegExp(`^${title}$`) }) });
}

/**
 * Arrasta com o mouse em passos, como um usuário. Com `aim`, corrige a mira no fim usando a posição
 * atual do alvo, que pode ter mudado com a rolagem automática.
 */
export async function mouseDrag(
  page: Page, from: { x: number; y: number }, to: { x: number; y: number },
  aim?: { locator: ReturnType<Page["locator"]>; zone: "top" | "center" },
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 18 });
  if (aim) {
    await page.waitForTimeout(100);
    const box = (await aim.locator.boundingBox())!;
    await page.mouse.move(box.x + 200, aim.zone === "top" ? box.y + 4 : box.y + box.height / 2, { steps: 4 });
  }
  await page.waitForTimeout(150);
}

/** Select Portuguese explicitly for existing interaction scenarios. */
export async function usePortuguese(page: Page) {
  const path = new URL(page.url()).pathname;
  await page.goto("/settings#idioma");
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: "Português (Brasil)", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await page.goto(path);
}

export async function openPortugueseLocalWorkspace(page: Page) {
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
}

export async function selectFeitoDark(page: Page) {
  await page.emulateMedia({ colorScheme: "light" });
  const follow = page.getByRole("switch", { name: "Seguir o sistema" });
  await expect(follow).toBeChecked();
  await follow.click();
  await expect(follow).not.toBeChecked();
  const dark = page.getByRole("radio", { name: "Feito Escuro", exact: true });
  await dark.click();
  await expect(dark).toBeChecked();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "feito-dark");
}

/** Abre o menu do nome: na barra lateral ou, no celular, no topo da aba Navegar. */
export async function openAccountMenu(page: Page) {
  const button = page.locator(".account-btn");
  if (await button.isVisible()) return button.click();
  await page.locator('.tabbar a[href$="/browse"]').click();
  await page.locator(".account-card").click();
}

/** Páginas que saíram dos Ajustes e abrem pelo menu do nome. */
const ACCOUNT_PAGES = new Set(["Conta", "Perfil", "Projetos arquivados", "Espaços de trabalho"]);

/** Abre Perfil, Projetos arquivados, Conta ou Espaços de trabalho pelo menu do nome: na barra lateral ou, no celular, na aba Navegar. */
export async function openAccountPage(page: Page, name: string) {
  await openAccountMenu(page);
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}

/** Abre uma seção dos Ajustes: aba em telas largas, linha da lista no celular. */
export async function openSettingsSection(page: Page, name: string) {
  if (ACCOUNT_PAGES.has(name)) return openAccountPage(page, name);
  await expect(page.locator(".settings")).toBeVisible();
  if (page.viewportSize()!.width >= 600) {
    await page.getByRole("tab", { name, exact: true }).click();
    return;
  }
  // Numa seção, o topo só tem o botão Voltar, que leva à lista.
  const link = page.locator(".set-list a").filter({ has: page.getByText(name, { exact: true }) });
  if (!await link.isVisible()) await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await link.click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}

/**
 * Mostra a descrição do editor de tarefa. No celular ela fica em Mais opções até ser pedida; no desktop já está lá.
 * Os nomes mudam com o idioma da conta.
 */
export async function showDescription(page: Page, scope: Page | Locator, names = { more: "Mais opções", description: "Descrição" }) {
  const more = scope.getByRole("button", { name: names.more, exact: true });
  if (!await scope.getByRole("textbox", { name: names.description, exact: true }).count() && await more.isVisible()) {
    await more.click();
    await page.getByRole("menuitem", { name: names.description, exact: true }).click();
  }
}
