import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

async function openProject(page: Page, persist = false) {
  let workspace = newPortugueseWorkspace();
  const create = async (path: string, body: object) => {
    const result = await handleLocal(workspace, { method: "POST", path, body });
    expect(result.status).toBe(201);
    workspace = result.workspace;
    return (result.body as { id: string }).id;
  };
  const projectId = await create("/projects", { name: "Casa" });
  for (const [name, title] of [["Jardim", "Regar as plantas"], ["Cozinha", "Comprar pão"]]) {
    const sectionId = await create(`/projects/${projectId}/sections`, { name });
    await create("/tasks", { title, projectId, sectionId });
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } }, false, undefined, persist);
  await page.goto(`/#/projects/${projectId}`);
}

test("recolhe somente a seção escolhida e mantém o estado entre Lista e Tabela", async ({ page }) => {
  await openProject(page);
  const garden = page.getByRole("region", { name: "Jardim", exact: true });
  const kitchen = page.getByRole("region", { name: "Cozinha", exact: true });
  const addTask = { name: "Adicionar tarefa", exact: true };
  const collapse = garden.getByRole("button", { name: "Recolher seção" });
  const expand = garden.getByRole("button", { name: "Expandir seção" });
  await expect(garden.getByText("Regar as plantas", { exact: true })).toBeInViewport();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.press("Enter");
  await expect(expand).toBeFocused();
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(garden.getByRole("button", addTask)).toHaveCount(0);
  await expect(garden.getByText("Regar as plantas", { exact: true })).not.toBeInViewport();
  await expect(kitchen.getByText("Comprar pão", { exact: true })).toBeInViewport();

  await page.getByRole("button", { name: "Mostrar: Lista" }).click();
  await page.getByRole("radiogroup", { name: "Layout do projeto" }).getByRole("radio", { name: "Tabela" }).click();
  await page.keyboard.press("Escape");

  const tableGarden = page.getByRole("rowgroup", { name: "Jardim", exact: true });
  const tableKitchen = page.getByRole("rowgroup", { name: "Cozinha", exact: true });
  const tableExpand = tableGarden.getByRole("button", { name: "Expandir seção" });
  const gardenTask = tableGarden.getByRole("button", { name: "Regar as plantas", exact: true });
  await expect(tableExpand).toHaveAttribute("aria-expanded", "false");
  await expect(gardenTask).toHaveCount(0);
  await expect(tableKitchen.getByRole("button", { name: "Comprar pão", exact: true })).toBeInViewport();
  await tableExpand.click();
  await expect(gardenTask).toBeInViewport();
  await expect(tableGarden.getByRole("button", addTask)).toBeVisible();
  await tableGarden.getByRole("button", { name: "Recolher seção" }).click();
  await expect(gardenTask).toHaveCount(0);
});

for (const layout of ["Lista", "Painel", "Tabela"] as const) {
  test(`reordena seções com suas tarefas em ${layout} e preserva a ordem ao reabrir`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await openProject(page, true);
    if (layout !== "Lista") {
      await page.getByRole("button", { name: "Mostrar: Lista" }).click();
      await page.getByRole("radiogroup", { name: "Layout do projeto" }).getByRole("radio", { name: layout }).click();
      await page.keyboard.press("Escape");
    }
    if (layout === "Tabela") await page.getByRole("button", { name: "Tarefa", exact: true }).click();
    const board = layout === "Painel";
    const group = layout === "Tabela" ? "rowgroup" : "region";
    const sections = page.getByRole(group, { name: board ? /^Coluna (Jardim|Cozinha)$/ : /^(Jardim|Cozinha)$/ });
    const garden = page.getByRole(group, { name: board ? "Coluna Jardim" : "Jardim", exact: true });
    const kitchen = page.getByRole(group, { name: board ? "Coluna Cozinha" : "Cozinha", exact: true });
    const grip = kitchen.getByRole("button", { name: "Mover seção Cozinha" });
    await expect(sections).toHaveCount(2);
    const source = page.locator("[data-section-source]");
    const preview = page.locator(".section-preview");
    const gap = page.locator("[data-section-gap][data-open]");
    const axis = board ? "width" : "height";
    // A troca de layout e o pouso anterior deslizam as colunas; medir no meio disso põe o arraste no lugar errado.
    const settled = () => expect.poll(() => page.locator(".project-content").evaluate((node) => node.getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity).length)).toBe(0);
    for (const cancel of [true, false]) {
      await settled();
      await grip.hover();
      const from = (await grip.boundingBox())!;
      const to = (await garden.getByRole("button", { name: "Mover seção Jardim" }).boundingBox())!;
      const expanded = (await kitchen.boundingBox())![axis];
      const transition = await kitchen.evaluateHandle((section, property) => {
        const phases = { collapse: false, expand: false };
        function record(event: Event) {
          if (!(event instanceof TransitionEvent) || event.propertyName !== property) return;
          if (section.hasAttribute("data-section-source")) phases.collapse = true;
        }
        section.addEventListener("transitionrun", record);
        // Ao pousar, a seção cresce por Web Animations, que sobrevivem à troca de lugar no DOM.
        const landing = new MutationObserver(() => {
          if (!phases.collapse || !section.hasAttribute("data-section-landing")) return;
          phases.expand = section.getAnimations({ subtree: true }).length > 0;
          landing.disconnect();
          section.removeEventListener("transitionrun", record);
        });
        landing.observe(section, { attributes: true, attributeFilter: ["data-section-landing"] });
        return phases;
      }, board ? "clip-path" : "grid-template-rows");
      const targetX = board ? to.x + to.width / 2 : from.x + from.width / 2;
      const targetY = board ? from.y + from.height / 2 : to.y + to.height / 2;
      await page.mouse.down();
      await page.mouse.move(targetX, targetY, { steps: 12 });
      await expect(preview).toHaveText("Cozinha");
      await expect(gap).toBeVisible();
      await expect.poll(() => transition.evaluate(({ collapse }) => collapse)).toBe(true);
      await expect.poll(() => source.evaluate((node, horizontal) => {
        const rect = node.getBoundingClientRect();
        return horizontal ? rect.width : rect.height;
      }, board)).toBeLessThan(1);
      const previewSize = (await preview.boundingBox())![axis];
      expect(previewSize).toBeLessThan(expanded);
      await expect.poll(async () => (await gap.boundingBox())?.[axis]).toBeCloseTo(previewSize, 0);
      if (cancel) await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(preview).toHaveCount(0);
      await expect(sections.first()).toHaveAccessibleName(cancel ? /Jardim$/ : /Cozinha$/);
      await expect.poll(() => transition.evaluate(({ expand }) => expand)).toBe(true);
      await expect.poll(async () => (await kitchen.boundingBox())?.[axis]).toBeCloseTo(expanded, 0);
      await transition.dispose();
    }

    await expect(page.getByText("Seção reordenada", { exact: true })).toBeVisible();
    await page.reload();
    await expect(sections.first()).toHaveAccessibleName(/Cozinha$/);
    await expect(kitchen.getByText("Comprar pão", { exact: true })).toBeVisible();
    await expect(garden.getByText("Regar as plantas", { exact: true })).toBeVisible();

    await grip.press("Enter");
    await page.getByRole("menuitem", { name: board ? "Mover para a direita" : "Mover para baixo", exact: true }).press("Enter");
    await expect(sections.first()).toHaveAccessibleName(/Jardim$/);
    await expect(grip).toBeFocused();
  });
}

test.describe("seções no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "dark" });

  test("reordena uma seção por toque prolongado na Lista", async ({ page, context }) => {
    await openProject(page);
    const garden = page.getByRole("region", { name: "Jardim", exact: true });
    const kitchen = page.getByRole("region", { name: "Cozinha", exact: true });
    const grip = kitchen.getByRole("button", { name: "Mover seção Cozinha" });
    await expect(grip).toBeInViewport();
    const from = (await grip.boundingBox())!;
    const to = (await garden.getByRole("button", { name: "Mover seção Jardim" }).boundingBox())!;
    const x = from.x + from.width / 2;
    const y = from.y + from.height / 2;
    const target = to.y + to.height / 2;
    const touch = await context.newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await expect(page.locator(".section-preview")).toHaveText("Cozinha");
    for (const progress of [0.25, 0.5, 0.75, 1]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (target - y) * progress }] });
    }
    await expect(page.locator("[data-section-gap][data-open]")).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("region", { name: /^(Jardim|Cozinha)$/ }).first()).toHaveAccessibleName("Cozinha");
    await expect(page.getByText("Seção reordenada", { exact: true })).toBeVisible();
  });
});
