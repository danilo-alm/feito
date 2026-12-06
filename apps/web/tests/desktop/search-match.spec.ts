import { expect, type Page } from "@playwright/test";
import { handleLocal, type Workspace } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openSearch(page: Page, route: string) {
  let workspace: Workspace = newPortugueseWorkspace();
  const write = async (path: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path, body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
    return result.body as { id: string };
  };
  const project = await write("/projects", { name: "Contratos" });
  await write("/projects", { name: "A" });
  await write("/projects", { name: "Agenda" });
  await write("/projects", { name: "Equipe" });
  await write("/labels", { name: "Assunto" });
  await write("/tasks", { title: "Agendar" });
  await write("/tasks", { title: "Reunir", description: "A" });
  await write("/tasks", { title: "Enviar contrato à Marina", description: "Guardar uma cópia do contrato." });
  await write("/tasks", {
    title: "Revisar proposta", projectId: project.id, dueDate: "2026-01-02",
    description: "Comparar os valores com o que foi combinado em outubro.\n\nO prazo está na cláusula 4 do **contrato**, junto com a multa por atraso e as condições de renovação para o próximo ano.",
  });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto(`/#/${route}`);
  await page.getByRole("button", { name: "Buscar", exact: true }).filter({ visible: true }).first().click();
  return page.getByRole("dialog", { name: "Buscar" });
}

for (const width of [1100, 390]) {
  test(`Os atalhos da pesquisa cabem sem rolagem em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const dialog = await openSearch(page, width < 600 ? "browse" : "today");
    const input = dialog.getByRole("combobox");
    const shortcuts = dialog.getByRole("option");
    const body = dialog.locator(".search-panel-body");
    const scrollRange = () => body.evaluate((element) => element.scrollHeight - element.clientHeight);

    await expect(input).toHaveValue("");
    await expect(shortcuts).toHaveCount(10);
    await expect.poll(scrollRange).toBe(0);
    await expect(shortcuts.last()).toBeInViewport({ ratio: 1 });

    await page.setViewportSize({ width, height: 480 });
    await expect.poll(scrollRange).toBeGreaterThan(0);
    await input.press("ArrowUp");
    await expect(shortcuts.last()).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(shortcuts.last()).toBeInViewport({ ratio: 0.95 });
    await expect(dialog.getByRole("button", { name: "Busca avançada" })).toBeInViewport({ ratio: 1 });
  });

  test(`A pesquisa prioriza projetos e títulos em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const dialog = await openSearch(page, width < 600 ? "browse" : "today");
    const input = dialog.getByRole("combobox");
    await input.fill("A");

    await expect(dialog.getByRole("group")).toHaveCount(6);
    await expect(dialog.getByRole("heading")).toHaveText(["Meus projetos", "Tarefas", "Etiquetas", "Navegação", "Descrição", "Atalhos"]);
    await expect(dialog.getByRole("group").nth(0).locator(".search-option-name")).toHaveText(["A", "Agenda", "Contratos"]);
    await expect(dialog.getByRole("group").nth(1).locator(".search-option-name").first()).toHaveText("Agendar");
    await expect(dialog.getByRole("group").nth(4).locator(".search-option-name")).toHaveText("Reunir");
    await expect(dialog.getByRole("option", { name: "A", exact: true })).toHaveAttribute("aria-selected", "true");
    await input.press("Enter");
    await expect(page).toHaveURL(/#\/projects\//);
  });

  test(`A pesquisa mostra o trecho da descrição que casou em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const dialog = await openSearch(page, width < 600 ? "browse" : "today");
    await dialog.getByRole("combobox").fill("CONTRATO");

    const described = dialog.getByRole("option", { name: /Revisar proposta/ });
    await expect(described).toContainText("cláusula 4 do contrato, junto com a multa");
    await expect(described.locator("mark")).toHaveText(["contrato"]);
    await expect(described.locator("mark")).toBeInViewport({ ratio: 1 });

    const titled = dialog.getByRole("option", { name: /Enviar contrato/ });
    await expect(titled.locator("mark")).toHaveText(["contrato"]);
    await expect(titled).not.toContainText("Guardar uma cópia");
    await expect(dialog.getByRole("option", { name: "Contratos", exact: true }).locator("mark")).toHaveText(["Contrato"]);
    expect(await dialog.locator(".search-panel-body").evaluate((body) => body.scrollWidth - body.clientWidth)).toBe(0);

    if (process.env.SHOTS) for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env.SHOTS}/${width}-${scheme}.png` });
    }
  });
}
