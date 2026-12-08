import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, openSettingsSection, test } from "./fixtures";

for (const { width, colorScheme } of [
  { width: 1180, colorScheme: "light" },
  { width: 390, colorScheme: "dark" },
] as const) {
  test(`o mascote escolhido aparece nos Ajustes (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/settings");

    const mascot = page.locator(".mascot-walk .mascot");
    await expect(mascot).toBeInViewport();
    await openSettingsSection(page, "Ambiente");
    const choices = page.getByRole("group", { name: "Mascote", exact: true });
    await choices.getByRole("button", { name: "Tux", exact: true }).click();
    await expect(mascot).toHaveClass(/\bmc-tux\b/);
    await choices.getByRole("button", { name: "Nenhum", exact: true }).click();
    await expect(mascot).toHaveCount(0);
    await choices.getByRole("button", { name: "Tux", exact: true }).click();
    await page.goto("/#/focus");
    await expect(page.getByRole("heading", { name: "Foco", level: 1 })).toBeVisible();
    await expect(mascot).toHaveCount(0);
  });
}
