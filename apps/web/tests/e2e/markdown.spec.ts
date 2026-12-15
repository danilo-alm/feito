import { expect, row, test } from "./fixtures";
import type { TaskDetail } from "@feito/core/types";

test("renderiza Markdown e preserva a fonte ao editar a descrição", async ({ page, api, isMobile }) => {
  const source = "## Planejamento\n\n**Materiais**\n\n- Madeira\n- Parafusos\n\n[Referência](https://example.com)";
  const task = await api<TaskDetail>("POST", "/tasks", { title: "Descrição em Markdown", description: source });
  await page.goto(`/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog", { name: task.title, exact: true });
  const preview = detail.getByRole("region", { name: "Descrição", exact: true });
  await expect(preview.getByRole("heading", { name: "Planejamento" })).toBeVisible();
  await expect(preview.locator("strong")).toHaveText("Materiais");
  await expect(preview.getByRole("listitem")).toHaveCount(2);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: test.info().outputPath(`markdown-${colorScheme}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await detail.getByRole("region", { name: "Descrição", exact: true }).click();
  const input = detail.getByRole("textbox", { name: "Descrição", exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(source);
  await input.fill(`${source}\n\n~~Revisado~~`);
  // No celular a descrição abre o modo Editar tarefa, que só termina ao salvar.
  if (isMobile) await detail.getByRole("button", { name: "Salvar alterações", exact: true }).click();
  else await detail.getByRole("textbox", { name: "Título", exact: true }).click();
  await expect(preview.locator("del")).toHaveText("Revisado");
  await expect.poll(() => api<TaskDetail>("GET", `/tasks/${task.id}`)).toMatchObject({ description: `${source}\n\n~~Revisado~~` });
  await page.reload();
  await expect(preview.locator("del")).toHaveText("Revisado");
  await page.keyboard.press("Escape");
  await expect(row(page, task.title)).toBeVisible();
});

test("Tab no título da nova tarefa entra na descrição editável também depois de adicionar outra", async ({ page, isMobile }) => {
  test.skip(isMobile, "No celular a descrição fica em Mais opções e sai da folha a cada tarefa adicionada");
  await page.goto("/inbox");
  const open = isMobile
    ? page.locator(".fab").and(page.getByRole("button", { name: "Adicionar tarefa", exact: true }))
    : page.getByRole("navigation", { name: "Navegação principal" }).getByRole("button", { name: /^Adicionar tarefa/ });
  await open.click();
  const quickAdd = page.getByRole("dialog", { name: "Adicionar tarefa" });
  const title = quickAdd.getByRole("textbox", { name: "Título da tarefa" });
  const description = quickAdd.getByRole("textbox", { name: "Descrição", exact: true });
  const preview = quickAdd.getByRole("region", { name: "Descrição", exact: true });

  // Pelo teclado: Enter na descrição adiciona e devolve o foco ao título, com a descrição em prévia.
  await title.fill("Comprar tinta");
  await title.press("Tab");
  await expect(description).toBeFocused();
  await description.fill("Branca, fosca");
  await description.press("Enter");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("");
  await expect(preview).toBeVisible();
  await title.fill("Comprar pincel");
  await title.press("Tab");
  await expect(description).toBeFocused();
  await expect(preview).toHaveCount(0);

  // Pelo mouse: o botão de adicionar também deixa a prévia, e o Tab seguinte ainda chega ao texto.
  await description.fill("Largo");
  await quickAdd.getByRole("button", { name: "Adicionar tarefa", exact: true }).click();
  await expect(preview).toBeVisible();
  await title.click();
  await title.fill("Comprar rolo");
  await title.press("Tab");
  await expect(description).toBeFocused();
});
