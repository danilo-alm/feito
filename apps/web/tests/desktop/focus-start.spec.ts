import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ reducedMotion: "no-preference" });

for (const width of [1180, 390]) {
  test(`mudar para a aba de projeto não pisca a barra de rolagem em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
    await page.addInitScript(() => localStorage.setItem("feito:show-scrollbars", "true"));
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/focus");
    await page.getByRole("button", { name: "Começar foco", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Começar foco" });
    const project = dialog.getByRole("tab", { name: "Projeto" });
    await expect(dialog.locator("..")).toHaveAttribute("data-state", "entered");
    await expect(dialog).toHaveCSS("scrollbar-width", "auto");

    await dialog.evaluate((node) => {
      const tabs = node.querySelector('[role="tablist"]')!;
      const observer = new MutationObserver(() => {
        const resize = node.getAnimations().find(({ effect }) =>
          effect instanceof KeyframeEffect && effect.getKeyframes().some((frame) => "height" in frame));
        if (!resize) return;
        observer.disconnect();
        node.dataset.resizeOverflow = String(node.scrollHeight > node.clientHeight);
        node.dataset.resizeScrollbar = getComputedStyle(node).scrollbarWidth;
      });
      observer.observe(tabs, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
    });
    await project.click();
    await expect(dialog).toHaveAttribute("data-resize-overflow", "true");
    await expect(dialog).toHaveAttribute("data-resize-scrollbar", "none");
    await expect(dialog).toHaveCSS("scrollbar-width", "auto");

    await page.setViewportSize({ width, height: 360 });
    await expect.poll(() => dialog.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0);
    await expect(dialog).toHaveCSS("scrollbar-width", "auto");
  });
}
