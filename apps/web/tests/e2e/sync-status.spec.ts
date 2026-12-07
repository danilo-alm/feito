import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { syncIndicator } from "./sync-indicator";

const matchesTheme = (locator: Locator) => expect.poll(() => locator.evaluate((element) =>
  getComputedStyle(element).backgroundColor === getComputedStyle(document.documentElement).backgroundColor,
)).toBe(true);

test("permite esconder o indicador e mantém a escolha ao recarregar", async ({ page }) => {
  await page.goto("/settings#aparencia");
  const toggle = page.getByRole("switch", { name: "Mostrar indicador de sincronização", exact: true });
  const sync = syncIndicator(page);
  await expect(toggle).toBeChecked();
  await expect(sync.dot).toBeVisible();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(sync.dot).toHaveCount(0);
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(sync.dot).toHaveCount(0);
  await toggle.focus();
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  await expect(sync.dot).toBeVisible();
});

test("a bolinha fica no menu do nome ou no topo e revela o estado ao receber foco", async ({ page }) => {
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  const sync = syncIndicator(page);
  await sync.expectLabel("Sincronizado");
  await expect(sync.dot).toHaveAttribute("data-sync", "current");
  // Uma bolinha só na tela.
  await expect(page.locator(".sync-status:visible, .sync-dot:visible")).toHaveCount(1);
  await expect(sync.label).toHaveCSS("opacity", "0");
  if (sync.narrow) {
    // No canto direito da barra do topo, do tamanho dos outros botões.
    const box = (await sync.button.boundingBox())!;
    const top = (await page.locator(".m-top").boundingBox())!;
    await expect(sync.button).toHaveCSS("width", "44px");
    expect(box.x + box.width).toBeGreaterThan(top.x + top.width - 16);
    expect(box.y).toBeGreaterThanOrEqual(top.y);
    expect(box.y + box.height).toBeLessThanOrEqual(top.y + top.height);
  } else {
    // Abaixo do nome, no lugar da bolinha do espaço.
    await expect(sync.dot).toHaveCSS("width", "6px");
    await expect(sync.button.locator(".account-sub")).toHaveText("Sincronizado");
  }
  await sync.button.focus();
  await expect(sync.label).toHaveCSS("opacity", "1");
  await matchesTheme(sync.label);
  await expect(sync.label).toHaveCSS("padding", "4px 10px");
  await expect(sync.label).toHaveCSS("border-radius", "999px");
  if (sync.narrow) await sync.button.press("Enter");
  else {
    await sync.button.press("Enter");
    const entry = page.getByRole("menuitem", { name: /^Alterações pendentes/ });
    await expect(entry).toContainText("Sincronizado");
    await entry.press("Enter");
  }
  const queue = page.getByRole("dialog", { name: "Alterações pendentes", exact: true });
  await expect(queue).toContainText("Nenhuma alteração pendente.");
  await page.keyboard.press("Escape");
  await expect(queue).toHaveCount(0);
  await expect(sync.button).toBeFocused();
});

test("com a barra lateral recolhida, a bolinha vai para o canto da tela", async ({ page, isMobile }) => {
  test.skip(isMobile, "O celular não tem barra lateral.");
  await page.goto("/today");
  const corner = page.getByRole("button", { name: "Sincronizado. Ver alterações pendentes", exact: true });
  await expect(corner).toBeHidden();
  await page.getByRole("button", { name: "Recolher menu lateral", exact: true }).click();
  await expect(corner).toBeVisible();
  await expect(corner).toHaveCSS("right", "8px");
  await expect(corner).toHaveCSS("bottom", "8px");
  await corner.hover();
  await expect(corner.locator("span")).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await expect(corner.locator("span")).toHaveCSS("opacity", "0");
  await page.getByRole("button", { name: "Mostrar menu lateral", exact: true }).click();
  await expect(corner).toBeHidden();
});

test("o menu do nome revela o estado no hover", async ({ page, isMobile }) => {
  test.skip(isMobile, "O celular usa toque e foco em vez de hover.");
  await page.goto("/today");
  const sync = syncIndicator(page);
  await sync.button.hover();
  await expect(sync.label).toHaveCSS("opacity", "1");
  await page.mouse.move(600, 400);
  await expect(sync.label).toHaveCSS("opacity", "0");
});
