import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const title = "Medir a parede";
const description = "Levar a trena e anotar as medidas";

async function openList(page: Page) {
  let workspace = newPortugueseWorkspace();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: workspace.preferences.timezone }).format(new Date());
  const created = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title, dueDate: today, description } });
  expect(created.status).toBeLessThan(400);
  workspace = created.workspace;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");
  return page.locator(".task").filter({ hasText: title }).locator(".t-desc");
}

test.describe("celular com toque", () => {
  test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

  test("escolhe uma data no calendário sem fechar o detalhe da tarefa", async ({ page }) => {
    const excerpt = await openList(page);
    await excerpt.tap();
    const detail = page.getByRole("dialog", { name: title, exact: true });
    await detail.getByRole("button", { name: "Hoje", exact: true }).tap();

    const picker = page.getByRole("dialog", { name: "Data", exact: true });
    await expect(picker.getByLabel("Digite um vencimento")).not.toBeFocused();
    for (const name of [/^Hoje/, /^Amanhã/, /^Fim de semana/, /^Próxima semana/]) {
      await expect(picker.getByRole("button", { name })).toBeVisible();
    }
    await expect(picker.getByRole("button", { name: "Hora", exact: true })).toBeVisible();
    await expect(picker.getByRole("button", { name: "Repetir", exact: true })).toBeVisible();

    const today = picker.locator('button[aria-current="date"]');
    const next = today.locator("xpath=following::button[contains(@class, 'cal-day')][1]");
    await next.tap();
    await expect(picker).toBeHidden();
    await expect(detail.getByRole("button", { name: "Amanhã", exact: true })).toBeVisible();
  });

  test("tocar na descrição da lista abre a tarefa em leitura, sem focar um campo", async ({ page }) => {
    const excerpt = await openList(page);
    const sheet = page.getByRole("dialog", { name: title, exact: true });
    const preview = sheet.getByRole("region", { name: "Descrição", exact: true });
    const input = sheet.getByRole("textbox", { name: "Descrição", exact: true });

    // A segunda abertura usa o detalhe já carregado, quando o título existia a tempo de receber o foco.
    for (let round = 0; round < 2; round++) {
      await excerpt.tap();
      await expect(preview).toContainText(description);
      await expect(sheet).toBeFocused();
      await expect(sheet.getByRole("textbox", { name: "Título", exact: true })).not.toBeFocused();
      await expect(input).toHaveCount(0);
      if (round === 0) {
        await page.keyboard.press("Escape");
        await expect(sheet).toBeHidden();
      }
    }

    // O clique do toque que abriu a tarefa pode cair na prévia: sem um toque começado nela, continua em leitura.
    await preview.evaluate((node) => node.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    await expect(input).toHaveCount(0);

    // Um toque na própria descrição abre a edição.
    await preview.tap();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(description);
  });
});

test("com mouse, clicar na descrição do detalhe já abre a edição", async ({ page }) => {
  const excerpt = await openList(page);
  await excerpt.click();
  const sheet = page.getByRole("dialog", { name: title, exact: true });
  await sheet.getByRole("region", { name: "Descrição", exact: true }).click();
  const input = sheet.getByRole("textbox", { name: "Descrição", exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(description);
});
