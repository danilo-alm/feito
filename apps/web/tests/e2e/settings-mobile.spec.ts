import { expect, test } from "./fixtures";

test("Ajustes no celular: lista, seção em tela própria e link direto", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Telas largas usam abas.");
  const title = (name: string) => page.getByRole("heading", { name, level: 1, exact: true });
  await page.goto("/browse");
  await page.getByRole("link", { name: "Ajustes", exact: true }).click();
  await expect(title("Ajustes")).toBeVisible();
  await expect(page.locator(".set-list a")).toHaveCount(6);
  await page.screenshot({ path: "/tmp/feito-web-settings-list.png" });

  const appearance = page.getByRole("link", { name: /^Aparência/ });
  await appearance.click();
  await expect(title("Aparência")).toBeFocused();
  await expect(title("Aparência")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "/tmp/feito-web-settings-appearance.png" });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  await expect(appearance).toBeFocused();
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await expect(page).toHaveURL(/\/browse$/);

  await page.goto("/settings#sync");
  await expect(title("Conta")).toBeVisible();
  await expect(page.getByRole("region", { name: "Sincronização", exact: true })).toBeInViewport();
  // A barra do topo acompanha a rolagem, com o botão de voltar ao alcance.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Ajustes", exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "/tmp/feito-web-settings-account.png" });
});
