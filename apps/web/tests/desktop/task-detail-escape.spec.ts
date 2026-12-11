import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const narrow of [false, true]) {
  test(`Esc salva a edição sem fechar o detalhe em janela ${narrow ? "estreita" : "ampla"}`, async ({ page }) => {
    await page.setViewportSize({ width: narrow ? 390 : 1180, height: 844 });
    const created = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/tasks", body: { title: "Título antigo", description: "Texto antigo" },
    });
    const task = created.body as TaskDetail;
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
    await page.goto(`/#/inbox?task=${task.id}`);
    const detail = page.getByRole("dialog");
    const title = detail.getByRole("textbox", { name: "Título", exact: true });
    const preview = detail.getByRole("region", { name: "Descrição", exact: true });
    const description = detail.getByRole("textbox", { name: "Descrição", exact: true });
    const row = page.locator(".task").filter({ has: page.locator(".t-title") });

    await title.click();
    await title.fill("Título novo");
    await title.press("Escape");
    await expect(detail).toBeFocused();
    await expect(title).toHaveValue("Título novo");
    await expect(row.locator(".t-title")).toHaveText("Título novo");

    // O foco continua preso no diálogo depois de sair do campo.
    await page.keyboard.press("Shift+Tab");
    expect(await detail.evaluate((element) => element.contains(document.activeElement) && element !== document.activeElement)).toBe(true);

    await preview.click();
    await description.fill("Texto **novo**");
    await description.press("Escape");
    // A descrição não fica com aparência de selecionada: o foco sai dela.
    await expect(detail).toBeFocused();
    await expect(preview).toHaveCSS("outline-style", "none");
    await expect(preview.locator("strong")).toHaveText("novo");
    await expect(row.locator(".t-desc strong")).toHaveText("novo");

    // Pela barra de formatação o Esc também só encerra a edição.
    await preview.press("Enter");
    await description.press("ControlOrMeta+A");
    const italic = detail.getByRole("button", { name: "Itálico", exact: true });
    await italic.focus();
    await page.keyboard.press("Escape");
    await expect(detail).toBeFocused();
    await expect(preview).toHaveCSS("outline-style", "none");

    // Sem campo em edição, Esc fecha.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // O foco automático no título (tarefa já carregada) não conta como edição.
    await row.locator(".t-click").click();
    await expect(detail).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("uma janela estreita com mouse continua usando digitação para a hora", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/tasks", body: { title: "Ligar para a oficina", dueDate: "2030-05-01" },
  });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);
  await page.getByRole("button", { name: "Adicionar horário", exact: true }).click();
  const date = page.getByRole("dialog", { name: "Data", exact: true });
  await date.getByRole("button", { name: "Hora", exact: true }).click();

  const picker = page.getByRole("dialog", { name: "Hora", exact: true });
  const field = picker.getByRole("combobox", { name: "Hora", exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("placeholder", "14:30");
  await expect(page.getByRole("spinbutton")).toHaveCount(0);
  // A janela estreita abre a folha, como no celular, mas sem roleta: com mouse, a hora é digitada.
  await expect(picker).toHaveClass(/\bpop-sheet\b/);
  await field.fill("905");
  await expect(page.getByRole("option", { name: "09:05", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("option", { name: "21:05", exact: true }).click();
  await picker.getByRole("button", { name: "Salvar", exact: true }).click();
  await date.getByRole("button", { name: "Hora: 21:05", exact: true }).click();
  // Clicar no campo não abre a lista: ela espera um número digitado.
  await field.click();
  await expect(page.getByRole("listbox", { name: "Sugestões de horário", exact: true })).toHaveCount(0);
  await field.fill("905");
  await field.press("Enter");
  await field.press("Enter");
  await expect(date.getByRole("button", { name: "Hora: 09:05", exact: true })).toBeVisible();
});
