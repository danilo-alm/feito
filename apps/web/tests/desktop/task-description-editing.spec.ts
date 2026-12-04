import { expect, type Locator, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openTask(page: Page, description: string) {
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/tasks", body: { title: "Editar descrição", description },
  });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  return {
    detail,
    preview: detail.getByRole("region", { name: "Descrição", exact: true }),
    input: detail.getByRole("textbox", { name: "Descrição", exact: true }),
  };
}

/** Arrasta do começo do texto de um elemento ao fim do texto de outro. */
async function dragText(page: Page, from: Locator, to: Locator) {
  await expect(from).toBeVisible();
  const edges = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()];
    const [first, last] = [rects[0], rects[rects.length - 1]];
    return { start: [first.left + 0.5, first.top + first.height / 2], end: [last.right - 0.5, last.top + last.height / 2] };
  };
  const [startX, startY] = (await from.evaluate(edges)).start;
  const [endX, endY] = (await to.evaluate(edges)).end;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 8 });
  await page.mouse.up();
}

const selected = (input: Locator) => input.evaluate((element: HTMLTextAreaElement) =>
  element.value.slice(element.selectionStart, element.selectionEnd));

test("selecionar na prévia abre a edição, e digitar substitui o trecho", async ({ page }) => {
  const { preview, input } = await openTask(page, "## Plano\n\nComprar **tinta azul** hoje.\n\n- Um\n- Dois");
  await dragText(page, preview.locator("strong"), preview.locator("strong"));
  await expect(input).toBeFocused();
  expect(await selected(input)).toBe("tinta azul");
  await page.keyboard.type("verniz");
  await expect(input).toHaveValue("## Plano\n\nComprar **verniz** hoje.\n\n- Um\n- Dois");

  await input.press("ControlOrMeta+Enter");
  await expect(preview.locator("strong")).toHaveText("verniz");
  await dragText(page, preview.getByRole("listitem").first(), preview.getByRole("listitem").last());
  await expect(input).toBeFocused();
  expect(await selected(input)).toBe("Um\n- Dois");

  await input.press("ControlOrMeta+Enter");
  await dragText(page, preview.getByRole("heading"), preview.getByRole("listitem").last());
  await expect(input).toBeFocused();
  await page.keyboard.type("Novo");
  await expect(input).toHaveValue("Novo");
});

test("Ctrl ou Cmd+Enter salva, e Tab e Shift+Tab mudam o recuo", async ({ page }) => {
  const { detail, preview, input } = await openTask(page, "- Um\n- Dois");
  await preview.click();
  await input.evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(element.value.length, element.value.length));
  await input.press("Tab");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("- Um\n  - Dois");
  await input.press("Shift+Tab");
  await expect(input).toHaveValue("- Um\n- Dois");
  // Sem recuo para desfazer, a edição continua aberta.
  await input.press("Shift+Tab");
  await expect(input).toBeFocused();
  await input.press("Tab");
  await input.press("ControlOrMeta+Enter");
  await expect(detail).toBeFocused();
  await expect(preview.locator("li li")).toHaveText("Dois");
});

test("na criação, Tab só recua quando há texto e Ctrl ou Cmd+Enter adiciona a tarefa", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/inbox");
  await page.getByRole("button", { name: "Adicionar tarefa", exact: true }).first().click();
  const editor = page.getByRole("form", { name: "Adicionar tarefa", exact: true });
  await editor.getByRole("textbox", { name: "Título da tarefa" }).fill("Com recuo");
  const input = editor.getByRole("textbox", { name: "Descrição", exact: true });
  await input.focus();
  await page.keyboard.press("Tab");
  // O campo vazio deixa o Tab seguir e volta à prévia.
  await expect(input).toHaveCount(0);
  await editor.getByRole("region", { name: "Descrição", exact: true }).click();
  await input.fill("- Um\n- Dois");
  await input.press("Tab");
  await expect(input).toHaveValue("- Um\n  - Dois");
  await input.press("ControlOrMeta+Enter");
  await expect(page.locator(".task").filter({ hasText: "Com recuo" })).toBeVisible();
});
