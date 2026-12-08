import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const width of [320, 390]) {
  test(`no celular, os Ajustes listam as seções e cada uma abre em tela própria (${width} px)`, { tag: "@platform" }, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 700 });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/settings");
    const title = (name: string) => page.getByRole("heading", { name, level: 1, exact: true });
    await expect(title("Ajustes")).toBeVisible();
    await expect(page.getByRole("tab")).toHaveCount(0);
    const rows = page.locator(".set-list a");
    const supportsFocusTray = testInfo.project.name !== "windows";
    await expect(rows).toHaveCount(supportsFocusTray ? 6 : 5);
    await expect(page.getByRole("link", { name: "Misc", exact: true })).toHaveCount(supportsFocusTray ? 1 : 0);
    if (supportsFocusTray) await expect(rows.last()).toHaveText("Misc");
    // Os espaços de trabalho, o perfil e os arquivados abrem pelo menu do nome, fora dos Ajustes.
    await expect(rows.first()).toContainText("Aparência");
    for (const label of await rows.locator(".set-label").all()) {
      expect(await label.evaluate((node) => node.getClientRects()[0].height)).toBeLessThan(24);
    }
    const appearance = page.getByRole("link", { name: /^Aparência/ });
    await expect(appearance).toContainText("Feito Claro");
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    expect(await fits()).toBe(true);
    await page.screenshot({ path: `/tmp/feito-settings-list-${width}.png` });

    await appearance.click();
    await expect(title("Aparência")).toBeFocused();
    await expect(title("Aparência")).toBeInViewport({ ratio: 1 });
    expect(await fits()).toBe(true);
    await page.screenshot({ path: `/tmp/feito-settings-appearance-${width}.png` });

    // O voltar da tela e o do sistema levam à lista, com o foco na linha de origem.
    await page.getByRole("link", { name: "Ajustes", exact: true }).click();
    await expect(title("Ajustes")).toBeVisible();
    await expect(appearance).toBeFocused();
    await page.getByRole("link", { name: /^Data e hora/ }).click();
    await expect(title("Data e hora")).toBeFocused();
    const format = page.getByLabel("Formato de hora", { exact: true });
    await expect(format).toHaveText(/24 horas/);
    await format.click();
    await page.getByRole("option", { name: /12 horas/ }).click();
    await expect(format).toHaveText(/12 horas/);
    await expect(format).not.toHaveAttribute("aria-busy", "true");
    expect(await fits()).toBe(true);
    await page.goBack();
    await expect(page.getByRole("link", { name: /^Data e hora/ })).toBeFocused();

    // A seção aberta continua a mesma ao alargar a janela.
    await appearance.click();
    await page.setViewportSize({ width: 1180, height: 800 });
    await expect(page.getByRole("tab", { name: "Aparência" })).toHaveAttribute("aria-selected", "true");
  });
}
