import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

/** Segunda-feira à tarde em Maceió: Em breve vai de terça, 27/10, a segunda, 2/11. */
const NOW = new Date("2026-10-26T18:00:00Z");

async function openUpcoming(page: Page, face: "cozy" | "classic", layout: "list" | "calendar" = "list") {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((face) => localStorage.setItem("feito:ambience", JSON.stringify({ face })), face);
  let workspace = newPortugueseWorkspace();
  workspace.preferences.upcomingLayout = layout;
  for (const body of [
    { title: "Comprar tinta", dueDate: "2026-10-27" },
    { title: "Pintar a sala", dueDate: "2026-10-29", dueTime: "14:00" },
  ]) {
    const result = await handleLocal(workspace, { method: "POST", path: "/tasks", body });
    expect(result.status).toBeLessThan(400);
    workspace = result.workspace;
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
}

/** Segura a leitura de Em breve até o teste liberar; com `fail`, a leitura falha. */
async function holdUpcomingRead(page: Page, fail = false) {
  await page.addInitScript((fail) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    const gate = Promise.withResolvers<void>();
    Object.assign(window, { releaseUpcoming: gate.resolve });
    internals.invoke = async (command, args) => {
      const query = (args as { request?: { query?: { kind?: string; spec?: { mode?: string } } } } | undefined)?.request?.query;
      if (command === "read_scope" && query?.kind === "taskView" && query.spec?.mode === "upcoming") {
        if (fail) throw new Error("Sem conexão com o servidor. Tente de novo.");
        await gate.promise;
      }
      return invoke(command, args);
    };
  }, fail);
}

for (const face of ["classic", "cozy"] as const) {
  test(`Em breve em lista na cara ${face === "classic" ? "clássica, sem cartão" : "aconchegante, com cartão"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openUpcoming(page, face);
    await page.goto("/#/upcoming");
    const row = page.locator(".task", { hasText: "Comprar tinta" });
    const card = page.locator(".task-card", { has: row });
    await expect(row).toBeVisible();
    const html = page.locator("html");
    if (face === "classic") {
      await expect(html).toHaveAttribute("data-face", "classic");
      await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(card).toHaveCSS("border-top-width", "0px");
      await expect(row).toHaveCSS("border-bottom-width", "1px");
    } else {
      await expect(html).not.toHaveAttribute("data-face");
      await expect(card).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(card).toHaveCSS("border-top-width", "1px");
    }
  });
}

test("na clássica, clicar não deixa as ações da linha acesas; o Tab deixa", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openUpcoming(page, "classic");
  await page.goto("/#/upcoming");
  const row = page.locator(".task", { hasText: "Comprar tinta" });
  const actions = row.locator(".t-acts");
  await row.locator(".t-click").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^Fechar/ }).first().click();
  await expect(dialog).toBeHidden();
  await page.mouse.move(2, 890);
  await expect(row.locator(".t-click")).toBeFocused();
  await expect(actions).toHaveCSS("opacity", "0");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(row.locator(".t-click")).toBeFocused();
  await expect(actions).toHaveCSS("opacity", "1");
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`o calendário carrega com a grade real e blocos no lugar das tarefas (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openUpcoming(page, "classic", "calendar");
    await holdUpcomingRead(page);
    await page.goto("/#/upcoming");
    const loading = page.getByRole("status", { name: "Carregando", exact: true }).and(page.locator(".pcal-loading"));
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".pcal").getByRole("group", { name: "Calendário", exact: true })).toBeVisible();
    if (viewport.width > 600) await expect(loading.locator(".pcal-wday")).toHaveCount(7);
    else await expect(loading.locator(".pcal-mday")).toHaveCount(7);
    await expect(loading.locator(".pcal-sk").first()).toBeVisible();
    await expect(loading.locator(".pcal-view")).toHaveAttribute("inert", "");
    await page.screenshot({ path: test.info().outputPath(`calendario-carregando-${viewport.width}.png`) });
    await page.evaluate(() => (window as unknown as { releaseUpcoming: () => void }).releaseUpcoming());
    await expect(loading).toHaveCount(0);
    await expect(page.locator(".pcal-sk")).toHaveCount(0);
    if (viewport.width > 600) await expect(page.locator(".pcal-col .pcal-block")).toContainText("Pintar a sala");
  });
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`na clássica, o erro de leitura fica no meio do espaço livre (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openUpcoming(page, "classic", "calendar");
    await holdUpcomingRead(page, true);
    await page.goto("/#/upcoming");
    const retry = page.getByRole("button", { name: "Tentar de novo" });
    await expect(retry).toBeVisible();
    const box = (await page.locator(".read-error").boundingBox())!;
    const middle = box.y + box.height / 2;
    expect(box.height).toBeGreaterThan(viewport.height / 2);
    const content = (await retry.boundingBox())!;
    expect(Math.abs(content.y - middle)).toBeLessThan(80);
    await page.screenshot({ path: test.info().outputPath(`erro-${viewport.width}.png`) });
  });
}
