import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test("mantém o blur da barra de título durante a transição do tema", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings#aparencia");

  await page.getByRole("switch", { name: "Seguir o sistema" }).click();
  const glass = page.locator(".tb-glass:not(.tb-glass-side)");
  await expect(glass).toHaveCSS("backdrop-filter", "blur(16px) saturate(1.2)");
  const before = await glass.evaluate((element) => getComputedStyle(element).backgroundImage);
  await glass.evaluate((element) => {
    document.documentElement.addEventListener("transitionrun", (event) => {
      if (event.propertyName !== "--bg" || event.target !== document.documentElement) return;
      const transition = document.documentElement.getAnimations().find((animation) =>
        animation instanceof CSSTransition && animation.transitionProperty === "--bg");
      const duration = transition?.effect?.getComputedTiming().activeDuration;
      if (!transition || typeof duration !== "number") return;
      transition.currentTime = duration / 2;
      const style = getComputedStyle(element);
      (element as HTMLElement).dataset.transitionBlur = style.backdropFilter;
      (element as HTMLElement).dataset.transitionBackground = style.backgroundImage;
    });
  });

  const dark = page.getByRole("radio", { name: "Feito Escuro" });
  await dark.click();
  await expect(dark).toBeChecked();
  await expect(glass).toHaveAttribute("data-transition-blur", "blur(16px) saturate(1.2)");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
  const after = await glass.evaluate((element) => getComputedStyle(element).backgroundImage);
  const during = await glass.getAttribute("data-transition-background");
  expect(during).not.toBe(before);
  expect(during).not.toBe(after);
  await expect(glass).toHaveCSS("backdrop-filter", "blur(16px) saturate(1.2)");
});

test("seleciona o Feito Darker como tema fixo", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings#aparencia");

  await page.getByRole("switch", { name: "Seguir o sistema" }).click();
  const darker = page.getByRole("radio", { name: "Feito Darker", exact: true });
  await darker.click();
  await expect(darker).toBeChecked();
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "feito-darker");
  await expect(root).toHaveCSS("--bg", "rgb(20, 21, 24)");
  await expect(root).toHaveCSS("--accent", "rgb(61, 214, 140)");

  await page.reload();
  await expect(darker).toBeChecked();
  await expect(root).toHaveAttribute("data-theme", "feito-darker");
});
