import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("o espaço sem conta avisa dos limites uma única vez", async ({ page, isMobile }, info) => {
  await page.goto("/sign-in");
  const notice = page.getByRole("dialog", { name: "Suas tarefas ficam só neste navegador" });
  await expect(page.getByRole("heading", { name: "Entrar no Feito" })).toBeVisible();
  await expect(notice).toBeHidden();
  await page.getByRole("button", { name: "Usar neste navegador, sem conta" }).click();

  await expect(notice).toBeVisible();
  await expect(notice.getByRole("listitem")).toHaveCount(3);
  await expect(notice).toContainText("entre em uma conta em Ajustes → Conta. A conta abre");
  const confirm = notice.getByRole("button", { name: "Entendi" });
  await expect(confirm).toBeFocused();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: info.outputPath(`aviso-${isMobile ? "celular" : "desktop"}-${colorScheme}.png`) });
  }

  // Recarregar sem fechar não conta como visto.
  await page.reload();
  await expect(notice).toBeVisible();
  if (isMobile) await confirm.click();
  else await page.keyboard.press("Escape");
  await expect(notice).toBeHidden();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
  await expect(page.getByText("Boas-vindas ao Feito!")).toBeVisible();
  await expect(notice).toBeHidden();
});
