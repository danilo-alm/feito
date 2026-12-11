import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("a duração é digitada com unidade, converte ao trocar e marca o fim no dia seguinte", async ({ page }) => {
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/tasks", body: { title: "Plantão", dueDate: "2026-11-19" },
  });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);
  const detail = page.getByRole("dialog");

  await detail.getByRole("button", { name: "Adicionar horário", exact: true }).click();
  await page.getByRole("dialog", { name: "Data", exact: true }).getByRole("button", { name: "Hora", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Hora", exact: true });
  const amount = form.getByRole("textbox", { name: "Duração", exact: true });
  const save = form.getByRole("button", { name: "Salvar", exact: true });

  // Sem hora não há duração; o campo continua na ordem do Tab.
  await expect(form.getByText("Defina a hora primeiro")).toBeVisible();
  await form.getByRole("combobox", { name: "Hora", exact: true }).fill("23:00");
  await page.keyboard.press("Tab");
  await expect(amount).toBeFocused();

  await amount.fill("2");
  await expect(form.getByText("Termina amanhã às 01:00 · 2 h")).toBeVisible();
  await amount.press("ArrowUp");
  await expect(amount).toHaveValue("2,5");

  // Trocar a unidade mantém a duração.
  await form.getByRole("button", { name: "Horas", exact: true }).click();
  await page.getByRole("option", { name: "Minutos", exact: true }).click();
  await expect(amount).toHaveValue("150");

  await amount.fill("2000");
  await expect(form.getByRole("alert")).toHaveText("Digite de 1 min a 24 h.");
  await expect(save).toBeDisabled();

  await amount.fill("150");
  await save.click();
  await expect(detail.getByRole("region", { name: "Data", exact: true }).getByRole("button", { name: "Hora: 23:00 – 01:30 +1", exact: true })).toBeVisible();
});

test("as sugestões de hora só abrem com um número e flutuam sobre o formulário, para cima quando falta espaço", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 460 });
  const created = await handleLocal(newPortugueseWorkspace(), {
    method: "POST", path: "/tasks", body: { title: "Plantão", dueDate: "2026-11-19" },
  });
  const task = created.body as TaskDetail;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto(`/#/inbox?task=${task.id}`);

  await page.getByRole("dialog").getByRole("button", { name: "Adicionar horário", exact: true }).click();
  await page.getByRole("dialog", { name: "Data", exact: true }).getByRole("button", { name: "Hora", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Hora", exact: true });
  const field = form.getByRole("combobox", { name: "Hora", exact: true });
  const amount = form.getByRole("textbox", { name: "Duração", exact: true });
  const suggestions = page.getByRole("listbox", { name: "Sugestões de horário", exact: true });

  await field.click();
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await expect(suggestions).toHaveCount(0);

  const before = await amount.boundingBox();
  await field.fill("2");
  await expect(suggestions).toBeVisible();
  // A lista fica fora do formulário e não empurra a duração.
  await expect(form.getByRole("listbox")).toHaveCount(0);
  expect(await amount.boundingBox()).toEqual(before);
  // Abre abaixo do campo quando cabe; senão, acima dele.
  const sides: string[] = [];
  for (const height of [460, 420, 400]) {
    await page.setViewportSize({ width: 800, height });
    await field.fill("");
    await field.fill("2");
    await expect(suggestions).toBeVisible();
    const list = (await suggestions.boundingBox())!;
    const input = (await field.boundingBox())!;
    const above = list.y + list.height <= input.y;
    expect(above || list.y >= input.y + input.height).toBe(true);
    expect(list.y).toBeGreaterThanOrEqual(0);
    expect(list.y + list.height).toBeLessThanOrEqual(height);
    sides.push(above ? "acima" : "abaixo");
  }
  expect(sides).toContain("acima");

  // Esc fecha só a lista; o clique numa sugestão escolhe o horário.
  await field.press("Escape");
  await expect(suggestions).toHaveCount(0);
  await expect(form).toBeVisible();
  await field.fill("23");
  await suggestions.getByRole("option", { name: "23:15", exact: true }).click();
  await expect(field).toHaveValue("23:15");
  await expect(form.getByText("Sem duração")).toBeVisible();
});
