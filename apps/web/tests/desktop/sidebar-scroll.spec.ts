import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ viewport: { width: 1000, height: 520 } });

test("Buscar fica alinhado e abre o painel sem sair da tela", async ({ page }, info) => {
  const task = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Revisar orçamento" } });
  expect(task.status).toBe(201);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: task.workspace } });
  await page.goto("/#/today");

  const sidebar = page.getByRole("navigation", { name: "Navegação principal" });
  const search = sidebar.getByRole("button", { name: "Buscar", exact: true });
  const inbox = sidebar.getByRole("link", { name: "Entrada" });
  const today = sidebar.getByRole("link", { name: "Hoje" });
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute("aria-keyshortcuts", "/");
  const [searchBox, inboxBox, todayBox] = await Promise.all([search.boundingBox(), inbox.boundingBox(), today.boundingBox()]);
  expect(searchBox).toEqual({ ...inboxBox, y: inboxBox!.y - (todayBox!.y - inboxBox!.y) });

  await inbox.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(search).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Buscar" });
  const field = dialog.getByRole("combobox");
  await expect(field).toBeFocused();
  const titlebar = await page.locator(".tb").boundingBox();
  expect((await dialog.boundingBox())!.y).toBeGreaterThan(titlebar!.y + titlebar!.height);
  await expect(dialog.getByRole("option", { name: "Adicionar tarefa" })).toBeVisible();
  await expect(page).toHaveURL(/#\/today$/);
  await field.press("ArrowDown");
  await expect(dialog.getByRole("option", { name: "Hoje" })).toHaveAttribute("aria-selected", "true");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", `feito-${colorScheme}`);
    await page.screenshot({ path: info.outputPath(`search-${colorScheme}.png`) });
  }
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();

  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await field.fill("orcamento");
  const result = dialog.getByRole("option", { name: /Revisar orçamento/ });
  await expect(result).toHaveAttribute("aria-selected", "true");
  await field.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Título", exact: true })).toHaveValue("Revisar orçamento");
  await expect(page).toHaveURL(/#\/today$/);
});

test.describe("busca por toque", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("abre no Navegar e leva o texto para os filtros avançados", async ({ page }, info) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/browse");
    await page.getByRole("button", { name: "Buscar", exact: true }).tap();
    const dialog = page.getByRole("dialog", { name: "Buscar" });
    const field = dialog.getByRole("combobox");
    await expect(dialog.getByRole("option", { name: "Adicionar tarefa" })).toBeInViewport();
    await expect(field).not.toBeFocused();
    await expect(page).toHaveURL(/#\/browse$/);
    await page.screenshot({ path: info.outputPath("search-touch.png") });

    await field.tap();
    await field.fill("sem correspondência");
    await expect(dialog.getByRole("status")).toHaveText("Nenhum resultado encontrado.Tente outro termo ou use a busca avançada.");
    await dialog.getByRole("button", { name: "Busca avançada" }).tap();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/#\/search$/);
    await expect(page.getByRole("searchbox")).toHaveValue("sem correspondência");
  });
});

test("com muitos projetos e etiquetas, só a lista rola e o topo e o menu do nome ficam à vista", async ({ page }) => {
  let workspace = newPortugueseWorkspace();
  const create = async (path: string, name: string) => {
    const result = await handleLocal(workspace, { method: "POST", path, body: { name } });
    expect(result.status).toBe(201);
    workspace = result.workspace;
  };
  for (let index = 1; index <= 14; index++) await create("/projects", `Projeto ${index}`);
  for (const name of ["casa", "rua", "agora"]) await create("/labels", name);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");

  const sidebar = page.locator("nav.side");
  const list = sidebar.locator(".side-scroll");
  const settings = sidebar.getByRole("button", { name: /^Menu de/ });
  const lastLabel = list.getByRole("link", { name: "rua" });
  await expect(list.getByRole("link", { name: "Projeto 14" })).toBeAttached();
  await expect(settings).toBeInViewport();
  await expect(lastLabel).not.toBeInViewport();

  await expect(list).toHaveCSS("scrollbar-width", "none");
  expect(await list.evaluate((node) => (node as HTMLElement).offsetWidth - node.clientWidth)).toBe(0);

  await list.hover();
  await page.mouse.wheel(0, 2000);
  await expect(lastLabel).toBeInViewport();
  await expect(sidebar.getByRole("button", { name: "Adicionar tarefa" })).toBeInViewport();
  await expect(settings).toBeInViewport();
  expect(await sidebar.evaluate((node) => node.scrollTop)).toBe(0);
  expect(await list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
});
