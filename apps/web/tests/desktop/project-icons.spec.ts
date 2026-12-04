import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openProject(page: Page) {
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/projects", body: { name: "Aulas de violão", icon: "music" },
  });
  const project = created.body as { id: string };
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/projects/${project.id}`);
}

test("escolhe um ícone do catálogo pelo título, com setas entre categorias", async ({ page }) => {
  await openProject(page);
  await page.getByRole("button", { name: "Mudar ícone e cor do projeto" }).click();
  const picker = page.getByRole("dialog", { name: "Ícone e cor do projeto" });
  const icons = picker.getByRole("group", { name: "Ícone" });
  await expect(icons.getByRole("button", { name: "Música", exact: true })).toBeInViewport();

  // "Geral" termina com uma linha incompleta: descer dali chega à primeira linha de "Trabalho", e subir volta.
  const last = icons.getByRole("button", { name: "Lixeira" });
  await last.focus();
  await page.keyboard.press("ArrowDown");
  const focused = icons.locator("button:focus");
  await expect(focused).not.toHaveAccessibleName("Lixeira");
  const work = await focused.getAttribute("aria-label");
  expect(["Maleta", "Gráfico", "Tendência", "Gráfico de pizza", "Apresentação", "Prancheta", "Documento"]).toContain(work);
  await page.keyboard.press("ArrowUp");
  await expect(last).toBeFocused();

  await picker.getByRole("searchbox", { name: "Buscar ícones" }).fill("violão");
  await expect(icons.getByRole("button")).toHaveCount(1);
  await icons.getByRole("button", { name: "Palheta" }).click();
  await expect(icons.getByRole("button", { name: "Palheta" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
});

test("busca e escolhe o ícone no formulário de novo projeto", async ({ page }) => {
  await openProject(page);
  await page.getByRole("button", { name: "Novo projeto" }).first().click();
  const form = page.getByRole("dialog", { name: "Novo projeto" });
  await form.getByRole("textbox", { name: "Nome do projeto" }).fill("Consultas");
  await form.getByRole("button", { name: /^Ícone/ }).click();
  const picker = page.getByRole("dialog", { name: "Ícone do projeto" });
  const search = picker.getByRole("searchbox", { name: "Buscar ícones" });
  await expect(search).toBeFocused();
  await search.fill("dentista");
  // Enter na busca não envia o formulário.
  await search.press("Enter");
  await expect(form).toBeVisible();
  await picker.getByRole("button", { name: "Dente" }).click();
  await expect(picker).toHaveCount(0);
  await expect(form.getByRole("button", { name: /^Ícone/ })).toHaveAccessibleName("Ícone Dente");
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "dark" });

  test("abre no ícone atual, sem focar a busca", async ({ page }) => {
    await openProject(page);
    await page.getByRole("button", { name: "Mudar ícone e cor do projeto" }).tap();
    const picker = page.getByRole("dialog", { name: "Ícone e cor do projeto" });
    const current = picker.getByRole("button", { name: "Música", exact: true });
    await expect(current).toBeFocused();
    await expect(current).toBeInViewport();
  });
});
