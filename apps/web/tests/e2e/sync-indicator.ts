import { expect, type Page } from "@playwright/test";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Bolinha de sincronização: em telas largas fica abaixo do nome, no menu da barra lateral, e a fila abre
 * pelo item “Alterações pendentes”; no celular é um botão no canto esquerdo da barra do topo.
 */
export function syncIndicator(page: Page) {
  const narrow = page.viewportSize()!.width < 600;
  const button = narrow ? page.locator(".sync-top") : page.locator(".account-btn");
  return {
    narrow,
    /** O que recebe o foco ao fechar a fila. */
    button,
    /** O elemento com a cor do estado (`data-sync`). */
    dot: narrow ? button : button.locator(".sync-dot"),
    label: button.locator(".sync-status-label"),
    async expectLabel(label: string) {
      if (narrow) await expect(button).toHaveAccessibleName(`${label}. Ver alterações pendentes`);
      else await expect(button).toHaveAccessibleName(new RegExp(`\\. ${escape(label)}$`));
    },
    async open() {
      await button.click();
      if (!narrow) await page.getByRole("menuitem", { name: /^Alterações pendentes/ }).click();
    },
  };
}
