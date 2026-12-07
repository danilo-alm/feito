import { expect } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("Ctrl+Z, Ctrl+Shift+Z e Ctrl+Y desfazem e refazem o texto fora do macOS", { tag: "@platform" }, async ({ page }, info) => {
  const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Comprar tinta" } });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  // As WebViews do Windows e do Linux não desfazem sozinhas: o que conta é o comando pedido pelo app.
  await page.addInitScript(() => {
    const commands: string[] = [];
    const execCommand = document.execCommand.bind(document);
    document.execCommand = (command, ...rest) => {
      commands.push(command);
      return execCommand(command, ...rest);
    };
    Object.assign(window, { editCommands: commands });
  });
  const commands = () => page.evaluate(() => (window as unknown as { editCommands: string[] }).editCommands.splice(0));
  await page.goto(`/#/inbox?task=${(created.body as TaskDetail).id}`);
  await expect(page.getByRole("dialog", { name: "Comprar tinta", exact: true })).toBeVisible();

  // Sem um campo de texto em foco, o atalho não é do app.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+z");
  expect(await commands()).toEqual([]);

  const detail = page.getByRole("dialog", { name: "Comprar tinta", exact: true });
  await detail.getByRole("textbox", { name: "Título" }).click();
  const field = page.locator("textarea:focus, input:focus");
  await page.keyboard.press("End");
  // De uma vez só: letra por letra, o navegador pode dividir a digitação em várias etapas de desfazer.
  await page.keyboard.insertText(" azul");
  await expect(field).toHaveValue("Comprar tinta azul");
  await commands();

  if (info.project.name === "macos") {
    // No macOS quem atende é o menu Editar.
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    expect(await commands()).toEqual([]);
    return;
  }
  await page.keyboard.press("Control+z");
  await expect(field).toHaveValue("Comprar tinta");
  await page.keyboard.press("Control+Shift+z");
  await expect(field).toHaveValue("Comprar tinta azul");
  await page.keyboard.press("Control+z");
  await expect(field).toHaveValue("Comprar tinta");
  await page.keyboard.press("Control+y");
  await expect(field).toHaveValue("Comprar tinta azul");
  expect(await commands()).toEqual(["undo", "redo", "undo", "redo"]);

  await page.keyboard.press("Control+Alt+z");
  expect(await commands()).toEqual([]);
});
