import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("o rodapé dos Ajustes pede ao Tauri para abrir a página de apoio", async ({ page }) => {
  let attempts = 0;
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.exposeFunction("openSupportForTest", () => ++attempts > 1);
  await page.goto("/#/settings");

  const footer = page.locator(".set-foot").filter({ has: page.getByRole("button", { name: "Licenças", exact: true }) });
  const support = footer.getByRole("button", { name: "Apoiar o Feito", exact: true });
  await expect(support).toBeVisible();
  await page.evaluate(() => {
    const { __TAURI_INTERNALS__: tauri, openSupportForTest } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, ...args: unknown[]) => Promise<unknown> };
      openSupportForTest: () => Promise<boolean>;
    };
    const invoke = tauri.invoke;
    tauri.invoke = async (command, ...args) => {
      if (command !== "open_support_page") return invoke.call(tauri, command, ...args);
      if (!(await openSupportForTest())) throw new Error("Navegador indisponível");
    };
  });

  await footer.getByRole("button", { name: "Licenças", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(support).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Não foi possível abrir a página de apoio no navegador.")).toBeVisible();
  expect(attempts).toBe(1);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await support.scrollIntoViewIfNeeded();
  await expect(support).toBeInViewport({ ratio: 1 });
  await support.click();
  await expect.poll(() => attempts).toBe(2);
  await expect(page).toHaveURL(/#\/settings$/);
});
