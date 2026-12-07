import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, openSettingsSection, test } from "./fixtures";

test("a barra acompanha a sessão de foco e a preferência do dispositivo", { tag: "@platform" }, async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "windows", "O contador está disponível no macOS e no GNOME.");
  if (testInfo.project.name === "linux") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } }, false, undefined, true);
  const tray = page.locator("html");
  const action = (detail: string) => page.evaluate((value) => {
    window.dispatchEvent(new CustomEvent("test:focus-tray-action", { detail: value }));
  }, detail);

  await page.goto("/#/settings");
  if (testInfo.project.name === "macos") {
    await expect(page.getByRole("tab").last()).toHaveText("Misc");
  }
  await openSettingsSection(page, "Misc");
  const always = page.getByRole("switch", { name: "Sempre mostrar o Pomodoro na barra do sistema" });
  await expect(always).toHaveAttribute("aria-checked", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(tray).toHaveAttribute("data-test-focus-tray", "null");
  await always.click();
  await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"idle","millis":1500000/);

  await page.goto("/#/focus");
  await page.getByRole("button", { name: "Começar foco", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Começar foco" });
  await dialog.getByRole("tab", { name: "Livre", exact: true }).click();
  await dialog.getByRole("button", { name: "Aumentar Foco", exact: true }).click();
  await dialog.getByRole("button", { name: "Começar 30 min", exact: true }).click();
  await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"running"/);

  if (testInfo.project.name === "macos") {
    await action("toggle");
    await expect(page.getByRole("button", { name: "Retomar", exact: true })).toBeVisible();
    await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"paused"/);
    await action("toggle");
    await expect(page.getByRole("button", { name: "Pausar", exact: true })).toBeVisible();
    await action("next");
    await expect(page.locator("#focus-phase")).toHaveText("Pausa");
    await expect(page.getByRole("timer")).toHaveText("5:00");
    await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"paused","millis":300000/);
    await action("toggle");
    await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"running"/);
  } else {
    await action("toggle");
    await expect(page.getByRole("button", { name: "Pausar", exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: "Encerrar sessão", exact: true }).click();
  await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"idle","millis":1800000/);

  await page.goto("/#/settings");
  await openSettingsSection(page, "Misc");
  await page.reload();
  await expect(always).toHaveAttribute("aria-checked", "true");
  await expect(tray).toHaveAttribute("data-test-focus-tray", /"mode":"idle","millis":1800000/);
  await always.click();
  await expect(tray).toHaveAttribute("data-test-focus-tray", "null");
});
