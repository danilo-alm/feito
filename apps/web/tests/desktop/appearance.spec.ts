import { expect, type Page } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

function stripeContrast(page: Page, screenshot: Buffer, rows: number[]) {
  return page.evaluate(async ({ base64, rows }) => {
    const bytes = Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return rows.map((y) =>
      context.getImageData(24, y, 1, 1).data[0] - context.getImageData(8, y, 1, 1).data[0]);
  }, { base64: screenshot.toString("base64"), rows });
}

test("a faixa superior não altera o contraste da saudação em Hoje", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  const greeting = page.locator(".main .greet");
  // Mede o vidro na posição real da saudação sem depender da rasterização da fonte.
  await page.addStyleTag({ content: ".main .greet { color: transparent; background: linear-gradient(to right, #000 0 16px, #fff 16px 32px) left top / 32px 100% no-repeat; }" });

  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(greeting).toBeVisible();
    const screenshot = await greeting.screenshot({ animations: "disabled", scale: "css" });
    expect(await stripeContrast(page, screenshot, [1, 10, 18]), `saudação em ${width}px`).toEqual([255, 255, 255]);
  }
});

test("o vidro do topo recupera o contraste gradualmente até chegar ao conteúdo", async ({ page }) => {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/today");
  await expect(page.locator(".tb-glass-main")).toBeVisible();
  await page.addStyleTag({ content: ".tb-row { visibility: hidden; }" });

  // As faixas dão uma referência de contraste constante para medir o efeito do vidro.
  await page.evaluate(() => {
    const pattern = document.createElement("div");
    pattern.style.cssText = "position:fixed;inset:0 0 auto;height:110px;z-index:20;pointer-events:none;" +
      "background:repeating-linear-gradient(to right,#000 0 16px,#fff 16px 32px)";
    document.body.append(pattern);
  });

  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const x = Math.floor((width - 64) / 32) * 32;
    const screenshot = await page.screenshot({ clip: { x, y: 20, width: 32, height: 32 }, scale: "css" });
    const [underBar, middle, tail, clear] = await stripeContrast(page, screenshot, [4, 13, 22, 31]);
    expect(underBar).toBeLessThan(middle);
    expect(middle).toBeLessThan(tail);
    expect(tail).toBeLessThan(clear);
    expect(clear - middle).toBeGreaterThan(32);
    expect(clear - tail).toBeGreaterThan(6);
    expect(clear).toBe(255);
  }
});

test("mantém o blur da barra de título durante a transição do tema", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.goto("/#/settings#aparencia");

  await page.getByRole("switch", { name: "Seguir o sistema" }).click();
  const glass = page.locator(".tb-glass:not(.tb-glass-side)");
  await expect(glass).toHaveCSS("backdrop-filter", "blur(16px) saturate(1.2)");
  const before = await glass.evaluate((element) => getComputedStyle(element).backgroundColor);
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
      (element as HTMLElement).dataset.transitionBackground = style.backgroundColor;
    });
  });

  const dark = page.getByRole("radio", { name: "Feito Escuro" });
  await dark.click();
  await expect(dark).toBeChecked();
  await expect(glass).toHaveAttribute("data-transition-blur", "blur(16px) saturate(1.2)");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme-transition");
  const after = await glass.evaluate((element) => getComputedStyle(element).backgroundColor);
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
