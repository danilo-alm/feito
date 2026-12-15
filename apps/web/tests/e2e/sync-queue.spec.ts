import type { Page } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import { expect, row, test, type Api } from "./fixtures";
import { syncIndicator } from "./sync-indicator";

const syncUrl = "**/api/v1/desktop-sync*";
const queueDialog = (page: Page) => page.getByRole("dialog", { name: "Alterações pendentes", exact: true });

async function openTask(page: Page, api: Api, title: string) {
  const task = await api<TaskDetail>("POST", "/tasks", { title });
  await page.goto("/inbox");
  await row(page, title).getByRole("button", { name: title, exact: true }).click();
  const field = page.getByRole("textbox", { name: "Título", exact: true });
  /** Enter grava o título. No celular ele sai do modo Editar tarefa, que termina ao fim da gravação. */
  const submit = async () => {
    await field.press("Enter");
    await expect(page.getByRole("button", { name: "Salvar alterações", exact: true })).toHaveCount(0);
  };
  return { task, field, submit };
}

test("junta as edições sem conexão em uma alteração e esvazia a fila ao reconectar", async ({ page, context, api }) => {
  const { task, field, submit } = await openTask(page, api, "Revisar contrato");
  await syncIndicator(page).expectLabel("Sincronizado");
  await context.setOffline(true);
  for (const title of ["Revisar contrato da sala", "Revisar contrato da loja", "Revisar contrato do depósito"]) {
    await field.fill(title);
    await submit();
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(row(page, "Revisar contrato do depósito")).toBeVisible();
  await syncIndicator(page).expectLabel("Sem conexão · 1 alteração pendente");

  await syncIndicator(page).open();
  const queue = queueDialog(page);
  const items = queue.getByRole("listitem");
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("Revisar contrato do depósito");
  await expect(items).toContainText("Tarefa: título");
  await expect(items).toContainText("Pendente");
  await expect(queue.getByRole("alert").filter({ hasText: "Sem conexão com o servidor" })).toBeVisible();
  await expect(queue.getByRole("button", { name: "Tentar de novo", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("queue.png") });

  // A lista aberta acompanha o envio.
  await context.setOffline(false);
  await expect(items).toHaveCount(0);
  await expect(queue).toContainText("Nenhuma alteração pendente.");
  await expect(queue).not.toContainText("Sem conexão com o servidor");
  await expect(queue.getByRole("button", { name: "Sincronizar agora", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("empty.png") });
  await expect.poll(() => api<TaskDetail>("GET", `/tasks/${task.id}`)).toMatchObject({ title: "Revisar contrato do depósito" });
  await page.keyboard.press("Escape");
  await expect(syncIndicator(page).button).toBeFocused();
  await syncIndicator(page).expectLabel("Sincronizado");
});

test("mostra a recusa do servidor, tenta de novo e descarta com confirmação", async ({ page, context, api }) => {
  const { task, field, submit } = await openTask(page, api, "Pagar fornecedor");
  let attempts = 0;
  await context.route(syncUrl, async (route) => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON().path !== `/tasks/${task.id}`) return route.fallback();
    attempts += 1;
    return route.fulfill({ status: 422, json: { error: { code: "INVALID", message: "O servidor recusou este título." } } });
  });
  await field.fill("Pagar fornecedor hoje");
  await submit();
  await page.keyboard.press("Escape");
  await syncIndicator(page).expectLabel("Sincronização interrompida · 1 alteração pendente");

  // Outra aba mostra a mesma contagem e o mesmo estado.
  const other = await context.newPage();
  await other.goto("/account");
  const entry = other.getByRole("button", { name: /^Alterações pendentes/ });
  await expect(entry).toContainText("1 alteração pendente");
  await entry.click();
  await expect(queueDialog(other).getByRole("listitem")).toHaveCount(1);

  await syncIndicator(page).open();
  const queue = queueDialog(page);
  const item = queue.getByRole("listitem");
  await expect(item).toContainText("Com erro");
  await expect(item.getByRole("alert")).toHaveText("O servidor recusou este título.");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: test.info().outputPath(`failed-${colorScheme}.png`) });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const before = attempts;
  const retry = item.getByRole("button", { name: "Tentar de novo", exact: true });
  await retry.focus();
  await retry.press("Enter");
  await expect.poll(() => attempts).toBeGreaterThan(before);
  await expect(item).toContainText("Com erro");
  await expect(retry).toBeFocused();

  await item.getByRole("button", { name: "Descartar…", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Descartar a alteração rejeitada?", exact: true });
  await confirmation.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(item).toHaveCount(1);
  await item.getByRole("button", { name: "Descartar…", exact: true }).click();
  await confirmation.getByRole("button", { name: "Descartar alteração", exact: true }).click();
  await expect(item).toHaveCount(0);
  await expect(queue).toBeVisible();
  await expect.poll(() => queue.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  await expect(queueDialog(other).getByRole("listitem")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(row(page, "Pagar fornecedor")).toBeVisible();
});
