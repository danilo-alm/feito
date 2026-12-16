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

test("o mascote pode ser levantado e cai de volta na borda", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");

  const mascot = page.locator(".mascot-grab");
  const position = page.locator(".mascot-pos");
  await expect(mascot).toBeInViewport();
  const box = (await mascot.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 140, { steps: 8 });
  await expect(mascot.locator(".mascot")).toHaveClass(/\bmc-held\b/);
  await expect.poll(async () => (await mascot.boundingBox())!.y).toBeLessThan(box.y - 80);

  await page.mouse.up();
  await expect(position).toHaveCSS("--mascot-y", "0px");
  await expect(mascot.locator(".mascot")).not.toHaveClass(/\bmc-(held|fall)\b/);
});

test("arremessado para cima, o mascote abre o pano e desce até a borda", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings");

  const mascot = page.locator(".mascot-grab");
  const chute = page.locator(".mascot-walk .mascot-chute");
  await expect(mascot).toBeInViewport();
  await expect(chute).toBeHidden();
  const box = (await mascot.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40, { steps: 4 });
  await page.mouse.move(x + 20, y - 260, { steps: 3 });
  await page.mouse.up();

  await expect(chute).toHaveAttribute("data-state", "glide");
  await expect(chute).toBeVisible();
  await expect(mascot.locator(".mascot")).toHaveClass(/\bmc-glide\b/);
  await expect(page.locator(".mascot-pos")).toHaveCSS("--mascot-y", "0px", { timeout: 10_000 });
  await expect(chute).toBeHidden({ timeout: 3_000 });
});
