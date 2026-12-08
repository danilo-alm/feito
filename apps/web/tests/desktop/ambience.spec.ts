import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("o gorro aparece em dezembro e pode ser desligado nos Ajustes", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-15T12:00:00Z"));
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings#ambiente");
  const controls = page.getByRole("group", { name: "Mascote", exact: true });
  const switcher = page.getByRole("switch", { name: "Acessórios sazonais" });
  const hats = controls.locator(".mc-acc-santa-hat");
  await expect(switcher).toBeChecked();
  for (const name of ["Picolé", "Tux"]) {
    await expect(controls.getByRole("button", { name, exact: true }).locator(".mc-acc-santa-hat")).toBeVisible();
  }
  await switcher.click();
  await expect(hats).toHaveCount(0);
  await page.reload();
  await expect(switcher).not.toBeChecked();
  await expect(hats).toHaveCount(0);
  await switcher.click();
  await expect(hats).toHaveCount(6);
});

for (const width of [1180, 390]) {
  test(`restaura os ajustes dos dois estilos após reabrir a janela (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/settings#ambiente");

    const faces = page.getByRole("group", { name: "Cara do app" });
    const cozy = faces.getByRole("button", { name: /^Aconchegante/ });
    const classic = faces.getByRole("button", { name: /^Clássica/ });
    const wallpapers = page.getByRole("group", { name: "Papel de parede" });
    const pets = page.getByRole("group", { name: "Mascote" });
    const greeting = page.getByRole("switch", { name: "Saudação no Hoje" });
    const sounds = page.getByRole("switch", { name: "Sons suaves" });
    const intensity = page.getByRole("slider", { name: "Intensidade" });
    const font = page.getByRole("button", { name: "Fonte" });
    const pickFont = async (name: string) => {
      await font.click();
      await page.getByRole("option", { name }).click();
    };

    await wallpapers.getByRole("button", { name: "Tux" }).click();
    await pets.getByRole("button", { name: "Pipoca" }).click();
    await intensity.press("End");
    await greeting.click();
    await sounds.click();
    // A fonte fica em Aparência, mas faz parte do estilo: cada cara do app lembra a sua.
    await page.goto("/#/settings#texto");
    await pickFont("OpenDyslexic");
    await expect(page.locator("html")).toHaveAttribute("data-title-font", "dyslexic");
    await expect(page.locator("h1.title").first()).toHaveCSS("font-family", /^OpenDyslexic/);
    await expect(page.locator("body")).toHaveCSS("font-family", /^OpenDyslexic/);
    await expect(font).toHaveCSS("font-family", /^OpenDyslexic/);
    await pickFont("Clássica");
    await page.goto("/#/settings#ambiente");
    await cozy.click();
    await expect(greeting).not.toBeChecked();
    await expect(page.locator("html")).not.toHaveAttribute("data-title-font");

    await classic.click();
    await expect(wallpapers.getByRole("button", { name: "Nenhum" })).toHaveAttribute("aria-pressed", "true");
    await expect(pets.getByRole("button", { name: "Nenhum" })).toHaveAttribute("aria-pressed", "true");
    await pets.getByRole("button", { name: "Novelo" }).click();
    await greeting.click();
    await page.reload();
    await expect(classic).toHaveAttribute("aria-pressed", "true");

    await cozy.click();
    await expect(wallpapers.getByRole("button", { name: "Tux" })).toHaveAttribute("aria-pressed", "true");
    await expect(pets.getByRole("button", { name: "Pipoca" })).toHaveAttribute("aria-pressed", "true");
    await expect(intensity).toHaveValue("100");
    await expect(greeting).not.toBeChecked();
    await expect(sounds).not.toBeChecked();
    await page.goto("/#/settings#texto");
    await expect(font).toHaveText("Clássica");

    await page.goto("/#/settings#ambiente");
    await classic.click();
    await expect(pets.getByRole("button", { name: "Novelo" })).toHaveAttribute("aria-pressed", "true");
    await expect(greeting).toBeChecked();
    await expect(sounds).toBeChecked();
  });
}
