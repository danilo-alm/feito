import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ hasTouch: true });

for (const shortcuts of [false, true]) {
  test(`toda a linha destacada abre o projeto ${shortcuts ? "com" : "sem"} atalhos`, async ({ page }) => {
    const workspace = newPortugueseWorkspace();
    const project = { ...workspace.projects[0], id: crypto.randomUUID(), isInbox: false,
      data: { ...workspace.projects[0].data, name: "Projeto de navegação" } };
    workspace.projects.push(project);
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
    await page.goto("/#/today");
    const row = page.locator(".proj-row").filter({ hasText: project.data.name });
    await expect(row).toBeVisible();
    const bounds = (await row.boundingBox())!;
    // Bordas laterais, faixas acima/abaixo do texto e espaço do atalho.
    const points = [
      { x: 2, y: bounds.height / 2 },
      { x: bounds.width / 2, y: 2 },
      { x: bounds.width / 2, y: bounds.height - 2 },
      { x: bounds.width - 2, y: bounds.height / 2 },
      ...(shortcuts ? [{ x: bounds.width - 22, y: bounds.height / 2 }] : []),
    ];
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const point of points) {
        if (shortcuts) {
          await page.evaluate(() => {
            const mac = /Mac|iPhone|iPad/.test(navigator.platform);
            document.dispatchEvent(new KeyboardEvent("keydown", mac ? { key: "Meta", metaKey: true } : { key: "Control", ctrlKey: true }));
          });
          await expect(row.locator(".project-shortcut")).toBeVisible();
        }
        await page.mouse.move(bounds.x + point.x, bounds.y + point.y);
        await expect(row).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await page.mouse.click(bounds.x + point.x, bounds.y + point.y);
        await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));
        await page.goto("/#/today");
      }
      await row.hover();
      await page.screenshot({ path: test.info().outputPath(`sidebar-${colorScheme}.png`) });
    }
    if (!shortcuts) {
      await row.hover();
      await row.getByRole("button", { name: `Ações de ${project.data.name}` }).click();
      await expect(page.getByRole("menuitem", { name: "Editar projeto", exact: true })).toBeVisible();
      await expect(page).toHaveURL(/\/today$/);
      await page.keyboard.press("Escape");
    }
    const link = row.getByRole("link", { name: project.data.name });
    await link.focus();
    await link.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/browse");
    await page.screenshot({ path: test.info().outputPath("mobile-dark.png") });
    await page.emulateMedia({ colorScheme: "light" });
    await page.screenshot({ path: test.info().outputPath("mobile-light.png") });
    await page.getByRole("link", { name: new RegExp(project.data.name) }).tap();
    await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));
  });
}

test("a tecla escolhida nos ajustes abre os projetos e aparece no rótulo", async ({ page }) => {
  const workspace = newPortugueseWorkspace();
  const project = { ...workspace.projects[0], id: crypto.randomUUID(), isInbox: false,
    data: { ...workspace.projects[0].data, name: "Projeto do atalho" } };
  workspace.projects.push(project);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/settings#dispositivo");
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
  await page.getByRole("button", { name: "Atalhos de projetos" }).click();
  await page.getByRole("option", { name: mac ? "⌥ Option" : "Alt" }).click();
  await expect(page.getByRole("button", { name: "Atalhos de projetos" })).toContainText(mac ? "⌥ Option" : "Alt");
  expect(await page.evaluate(() => localStorage.getItem("feito:project-shortcut-key"))).toBe("Alt");
  await page.screenshot({ path: test.info().outputPath("settings.png") });

  const row = page.locator(".proj-row").filter({ hasText: project.data.name });
  const index = await page.locator(".proj-row").evaluateAll((rows, name) => rows.findIndex((row) => row.textContent?.includes(name)), project.data.name);
  await page.keyboard.down("Alt");
  await expect(row.locator(".project-shortcut")).toHaveText(`${mac ? "⌥" : "Alt+"}${index + 1}`);
  await page.screenshot({ path: test.info().outputPath("sidebar-alt.png") });
  await expect(row.getByRole("link", { name: project.data.name })).toHaveAttribute("aria-keyshortcuts", new RegExp(`Alt\\+${index + 1}`));
  await page.keyboard.press(`Digit${index + 1}`);
  await page.keyboard.up("Alt");
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));
});
