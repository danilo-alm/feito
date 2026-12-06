import { expect, freshTest as test } from "./fixtures";
import { openPortugueseLocalWorkspace } from "./fixtures";

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`troca o tema ativo com movimento ${reducedMotion === "reduce" ? "reduzido" : "habilitado"}`, async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion });
    await page.addInitScript(() => {
      document.addEventListener("transitionrun", (event) => {
        if (event.target === document.documentElement && event.propertyName === "--bg") {
          document.documentElement.dataset.themeAnimated = document.documentElement.dataset.theme;
        }
      });
    });
    await page.goto("/sign-in");
    await openPortugueseLocalWorkspace(page);
    await page.goto("/settings#aparencia");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-theme", "feito-light");
    const dark = page.getByRole("radiogroup", { name: "Quando o sistema estiver escuro" });
    await dark.getByRole("radio", { name: "Feito Preto" }).click();
    await expect(root).toHaveAttribute("data-theme", "feito-light");
    await expect(root).not.toHaveAttribute("data-theme-animated");

    const light = page.getByRole("radiogroup", { name: "Quando o sistema estiver claro" });
    const latte = light.getByRole("radio", { name: "Catppuccin Latte" });
    if (isMobile) await latte.tap();
    else await latte.press("Enter");
    await expect(latte).toBeChecked();
    await expect(root).toHaveAttribute("data-theme", "catppuccin-latte");
    if (reducedMotion === "no-preference" && await page.evaluate(() => !!CSS.registerProperty)) {
      await expect(root).toHaveAttribute("data-theme-animated", "catppuccin-latte");
    } else {
      await expect(root).not.toHaveAttribute("data-theme-animated");
    }
    if (!isMobile) await expect(latte).toBeFocused();
  });
}

test("usa a paleta original no Feito Darker e lembra a escolha", async ({ page, isMobile }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/settings#aparencia");

  const root = page.locator("html");
  const darker = page.getByRole("radio", { name: "Feito Darker", exact: true });
  if (isMobile) await darker.tap();
  else await darker.press("Enter");
  await expect(darker).toBeChecked();
  await expect(root).toHaveAttribute("data-theme", "feito-light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "feito-darker");
  await expect(root).toHaveCSS("--bg", "rgb(20, 21, 24)");
  await expect(root).toHaveCSS("--accent", "rgb(61, 214, 140)");

  await page.getByRole("button", { name: /^Cor de destaque/ }).click();
  await page.getByRole("button", { name: "Violeta", exact: true }).click();
  await expect(root).toHaveCSS("--accent", "rgb(157, 140, 255)");

  await page.reload();
  await expect(darker).toBeChecked();
  await expect(root).toHaveAttribute("data-theme", "feito-darker");
  await expect(root).toHaveCSS("--accent", "rgb(157, 140, 255)");
});

test("mostra as barras de rolagem ao ativar a opção e lembra a escolha", async ({ page, isMobile }) => {
  await page.emulateMedia({ colorScheme: isMobile ? "dark" : "light" });
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/settings#aparencia");

  const switcher = page.getByRole("switch", { name: "Mostrar barras de rolagem" });
  const root = page.locator("html");
  const language = page.getByRole("button", { name: "Idioma", exact: true });
  const options = page.getByRole("listbox", { name: "Idioma" });
  await expect(switcher).not.toBeChecked();
  await expect(root).toHaveCSS("scrollbar-width", "none");
  await language.click();
  await expect(options).toHaveCSS("scrollbar-width", "none");
  await options.getByRole("option", { name: "Português (Brasil)", exact: true }).click();

  if (isMobile) await switcher.tap();
  else await switcher.press("Space");
  await expect(switcher).toBeChecked();
  await expect(root).toHaveCSS("scrollbar-width", "auto");
  await language.click();
  await expect(options).toHaveCSS("scrollbar-width", "auto");
  if (await page.evaluate(() => CSS.supports("scrollbar-color", "red transparent"))) {
    const scrollbarColor = await root.evaluate((element) => getComputedStyle(element).scrollbarColor);
    expect(scrollbarColor).not.toBe("auto");
    await expect(options).toHaveCSS("scrollbar-color", scrollbarColor);
  }

  await page.reload();
  await expect(switcher).toBeChecked();
  await expect(root).toHaveCSS("scrollbar-width", "auto");
  await switcher.click();
  await expect(root).toHaveCSS("scrollbar-width", "none");
  await page.reload();
  await expect(switcher).not.toBeChecked();
  await expect(root).toHaveCSS("scrollbar-width", "none");
});

test("personaliza o destaque apenas quando o tema ativo é do Feito", async ({ page, isMobile }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/sign-in");
  await openPortugueseLocalWorkspace(page);
  await page.goto("/settings#aparencia");

  const root = page.locator("html");
  const trigger = page.getByRole("button", { name: /^Cor de destaque/ });
  const palette = page.getByRole("dialog", { name: "Cor de destaque" });
  const green = palette.getByRole("button", { name: "Verde", exact: true });
  const teal = palette.getByRole("button", { name: "Verde-azulado" });
  const sky = palette.getByRole("button", { name: "Azul céu" });
  await expect(trigger).toHaveText("Verde");
  await expect(palette).toBeHidden();
  await trigger.click();
  await expect(palette.getByRole("button")).toHaveCount(20);
  await expect(palette.getByRole("button").last()).toHaveAccessibleName("Cor personalizada");
  await expect(palette.getByRole("button", { name: "Grafite" })).toHaveCount(0);
  await expect(palette).toHaveText("");
  await expect(green).toHaveAttribute("aria-pressed", "true");
  await expect(green.locator(".accent-swatch")).toHaveCSS("width", "20px");
  if (isMobile) await teal.tap();
  else {
    await expect(green).toBeFocused();
    await green.press("ArrowRight");
    await expect(teal).toBeFocused();
    await teal.press("Enter");
    await expect(trigger).toBeFocused();
  }
  await expect(trigger).toHaveText("Verde-azulado");
  await expect(palette).toBeHidden();
  await expect(root).toHaveCSS("--accent", "rgb(15, 118, 110)");

  const light = page.getByRole("radiogroup", { name: "Quando o sistema estiver claro" });
  await light.getByRole("radio", { name: "Catppuccin Latte" }).click();
  await expect(root).toHaveAttribute("data-theme", "catppuccin-latte");
  await expect(root).toHaveCSS("--accent", "rgb(136, 57, 239)");
  await expect(trigger).toBeDisabled();
  await expect(trigger).toHaveAccessibleDescription("O tema atual usa uma cor de destaque própria.");
  await expect(palette).toBeHidden();

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "feito-dark");
  await expect(trigger).toBeEnabled();
  await expect(trigger).toHaveText("Verde-azulado");
  await trigger.click();
  await expect(teal).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await expect(trigger).toBeFocused();

  const dark = page.getByRole("radiogroup", { name: "Quando o sistema estiver escuro" });
  await dark.getByRole("radio", { name: "Feito Preto" }).click();
  await expect(root).toHaveAttribute("data-theme", "feito-black");
  await trigger.click();
  await sky.click();
  await expect(trigger).toHaveText("Azul céu");
  await expect(root).toHaveCSS("--accent", "rgb(56, 189, 248)");

  await page.reload();
  await expect(trigger).toHaveText("Azul céu");
  await expect(root).toHaveAttribute("data-theme", "feito-black");

  const followSystem = page.getByRole("switch", { name: "Seguir o sistema" });
  await followSystem.click();
  await expect(followSystem).not.toBeChecked();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "feito-black");
  await expect(trigger).toBeEnabled();

  await trigger.click();
  await palette.getByRole("button", { name: "Cor personalizada" }).click();
  const editor = page.getByRole("dialog", { name: "Cor personalizada" });
  const hex = editor.getByRole("textbox", { name: "Código hexadecimal" });
  await expect(hex).toHaveValue("#38BDF8");
  await editor.getByRole("slider", { name: "Matiz" }).press("ArrowRight");
  await expect(hex).not.toHaveValue("#38BDF8");
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveText("Azul céu");

  await trigger.click();
  await palette.getByRole("button", { name: "Cor personalizada" }).click();
  const save = editor.getByRole("button", { name: "Salvar" });
  const plane = editor.locator(".accent-plane");
  const position = { x: 55, y: 80 };
  if (isMobile) await plane.tap({ position });
  else await plane.click({ position });
  await expect(hex).not.toHaveValue("#38BDF8");
  await hex.fill("#00");
  await expect(save).toBeDisabled();
  await hex.fill("#000000");
  await save.click();
  await expect(trigger).toHaveText("#000000");
  await expect(root).toHaveAttribute("data-accent", "custom");
  await expect(root).not.toHaveCSS("--accent", "rgb(0, 0, 0)");
  await page.reload();
  await expect(trigger).toHaveText("#000000");
  await expect(root).toHaveAttribute("data-accent", "custom");
});
