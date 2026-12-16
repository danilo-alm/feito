import type { Page } from "@playwright/test";
import { expect, freshTest as test, openPortugueseLocalWorkspace, showDescription } from "./fixtures";

async function openQuickAdd(page: Page, isMobile: boolean) {
  const open = isMobile
    ? page.getByLabel("Adicionar tarefa", { exact: true })
    : page.getByRole("button", { name: "Adicionar tarefa Q", exact: true });
  await open.click();
  const editor = page.getByRole("dialog", { name: "Adicionar tarefa" });
  await expect(editor.getByLabel("Título da tarefa")).toBeFocused();
  return editor;
}

/** O rascunho é gravado depois de uma pausa de 500 ms na digitação; a espera cobre esse atraso de propósito. */
const waitForDraft = (page: Page) => page.waitForTimeout(800);

test("o texto de uma tarefa nova volta depois de fechar a página sem salvar", async ({ page, context, isMobile }) => {
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();

  let editor = await openQuickAdd(page, isMobile);
  await editor.getByLabel("Título da tarefa").fill("Pagar a conta de luz");
  await showDescription(page, editor);
  await editor.getByRole("textbox", { name: "Descrição" }).fill("Vence na sexta");
  await waitForDraft(page);

  // Fecha a aba sem salvar nem cancelar, como uma queda de energia.
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/inbox");
  await expect(reopened.getByRole("heading", { name: "Entrada", level: 1 })).toBeVisible();
  editor = await openQuickAdd(reopened, isMobile);
  await expect(editor.getByRole("status").filter({ hasText: "Rascunho restaurado" })).toBeVisible();
  await expect(editor.getByLabel("Título da tarefa")).toHaveValue("Pagar a conta de luz");
  await expect(editor.getByRole("textbox", { name: "Descrição" })).toHaveValue("Vence na sexta");

  // Salvar apaga o rascunho: a próxima abertura começa em branco.
  await editor.getByLabel("Título da tarefa").press("Enter");
  await expect(reopened.getByText(/Tarefa adicionada/)).toBeVisible();
  await reopened.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await reopened.reload();
  editor = await openQuickAdd(reopened, isMobile);
  await expect(editor.getByLabel("Título da tarefa")).toHaveValue("");
  await expect(editor.getByText("Rascunho restaurado")).toHaveCount(0);
});

test("a edição não salva volta com a opção de descartar", async ({ page, isMobile }) => {
  test.skip(isMobile, "A edição em linha é do desktop; no celular a tarefa abre no painel.");
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/inbox");
  const editor = await openQuickAdd(page, false);
  await editor.getByLabel("Título da tarefa").fill("Regar as plantas");
  await editor.getByLabel("Título da tarefa").press("Enter");
  await expect(page.getByText(/Tarefa adicionada/)).toBeVisible();
  await page.keyboard.press("Escape");

  const edit = page.getByRole("button", { name: "Editar “Regar as plantas”" });
  const form = page.getByRole("form", { name: "Salvar" });
  const title = form.getByLabel("Título da tarefa");
  await page.getByRole("button", { name: /^Concluir “Regar as plantas”/ }).hover();
  await edit.click();
  await title.fill("Regar as plantas da varanda");
  await waitForDraft(page);
  await page.reload();

  await page.getByRole("button", { name: /^Concluir “Regar as plantas”/ }).hover();
  await edit.click();
  await expect(form.getByRole("status").filter({ hasText: "Rascunho restaurado" })).toBeVisible();
  await expect(title).toHaveValue("Regar as plantas da varanda");
  await form.getByRole("button", { name: "Descartar rascunho" }).click();
  await expect(title).toHaveValue("Regar as plantas");
  await expect(form.getByText("Rascunho restaurado")).toHaveCount(0);
  await expect(title).toBeFocused();
});
