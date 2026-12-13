import { expect } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";
import { syncIndicator } from "../e2e/sync-indicator";

for (const narrow of [false, true]) {
  test(`bolinha de sincronização ${narrow ? "no topo da janela estreita" : "no menu do nome da janela ampla"}`, async ({ page }) => {
    if (narrow) await page.setViewportSize({ width: 390, height: 844 });
    const workspace = newPortugueseWorkspace();
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
      origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
      confirmed: workspace, working: workspace, pending: [], cursor: 0,
    } } });
    await page.goto("/#/today");
    const sync = syncIndicator(page);
    // Enquanto o código de Hoje carrega, o skeleton da rota tem o próprio cabeçalho com a bolinha; a tela troca
    // esse botão por outro ao montar. Mede e foca só o da tela pronta.
    await expect(page.getByRole("heading", { name: "Hoje", level: 1 })).toBeVisible();
    await expect(page.getByRole("status", { name: "Carregando" })).toHaveCount(0);
    await expect(sync.dot).toBeVisible();
    // Uma bolinha só: no canto de baixo ela só aparece com a barra lateral recolhida.
    await expect(page.locator(".sync-corner")).toBeHidden();
    await expect(page.locator(".sync-status:visible, .sync-dot:visible")).toHaveCount(1);
    await page.screenshot({ path: test.info().outputPath(`light-${narrow ? "narrow" : "wide"}.png`) });

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    if (narrow) {
      // Na faixa de título da janela estreita, a bolinha fecha as ferramentas, no canto direito.
      // A faixa monta as ferramentas por portal depois da tela: espera as duas antes de medir.
      const toolsBar = page.locator(".tb-tools-compact");
      await expect(toolsBar).toBeVisible();
      await expect(sync.button).toBeVisible();
      const box = (await sync.button.boundingBox())!;
      const tools = (await toolsBar.boundingBox())!;
      expect(box.x + box.width).toBe(tools.x + tools.width);
      expect(box.y).toBeLessThan(48);
    } else {
      await expect(sync.dot).toHaveCSS("width", "6px");
    }
    await sync.button.focus();
    await expect(sync.label).toHaveCSS("opacity", "1");
    await expect(sync.label).toHaveText("Desconectado");
    await expect(sync.label).toHaveCSS("padding", "4px 10px");
    await expect(sync.label).toHaveCSS("border-radius", "999px");
    const appBackground = await page.locator("html").evaluate((element) => getComputedStyle(element).backgroundColor);
    await expect(sync.label).toHaveCSS("background-color", appBackground);
    await page.screenshot({ path: test.info().outputPath(`dark-${narrow ? "narrow" : "wide"}.png`) });
  });
}

test("com a barra lateral recolhida, a bolinha volta ao canto da janela", async ({ page }) => {
  const workspace = newPortugueseWorkspace();
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "server", server: {
    origin: "https://feito.example", user: { id: "b1fa8244-3300-4383-abb7-80fd5216a6fb", email: "ana@example.test" },
    confirmed: workspace, working: workspace, pending: [], cursor: 0,
  } } });
  await page.goto("/#/today");
  const sync = syncIndicator(page);
  await expect(sync.dot).toHaveAttribute("data-sync", "disconnected");
  // A bolinha do nome tem a cor do estado: vermelha sem conexão.
  const red = await page.evaluate(() => {
    const probe = document.body.appendChild(Object.assign(document.createElement("i"), { style: "background: var(--late)" }));
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  await expect(sync.dot).toHaveCSS("background-color", red);
  await page.evaluate(() => { document.documentElement.dataset.sidebar = "collapsed"; });
  const corner = page.getByRole("button", { name: "Desconectado. Ver alterações pendentes", exact: true });
  await expect(corner).toBeVisible();
  await expect(corner).toHaveCSS("right", "8px");
  await expect(corner).toHaveCSS("bottom", "8px");
  await corner.click();
  const queue = page.getByRole("dialog", { name: "Alterações pendentes", exact: true });
  // Sem conexão, a fila vazia mostra o aviso do servidor, não a de fila vazia.
  await expect(queue.getByRole("alert").filter({ hasText: "Sem conexão com o servidor" })).toBeVisible();
  await expect(queue).not.toContainText("Nenhuma alteração pendente.");
  await page.keyboard.press("Escape");
  await expect(corner).toBeFocused();
});
