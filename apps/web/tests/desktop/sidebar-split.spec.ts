import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ viewport: { width: 1000, height: 520 } });

async function openWithProjects(page: Page) {
  let workspace = newPortugueseWorkspace();
  for (let index = 1; index <= 14; index++) {
    const result = await handleLocal(workspace, { method: "POST", path: "/projects", body: { name: `Projeto ${index}` } });
    expect(result.status).toBe(201);
    workspace = result.workspace;
  }
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: workspace } });
  await page.goto("/#/today");
}

const value = async (page: Page, attribute: "aria-valuenow" | "aria-valuemin" | "aria-valuemax") =>
  Number(await page.getByRole("separator", { name: "Redimensionar páginas e projetos" }).getAttribute(attribute));

test("a divisória entre páginas e projetos redimensiona por arraste e teclado, rola as duas áreas e persiste", async ({ page }, info) => {
  await openWithProjects(page);
  const sidebar = page.getByRole("navigation", { name: "Navegação principal" });
  const separator = sidebar.getByRole("separator", { name: "Redimensionar páginas e projetos" });
  const completed = sidebar.getByRole("link", { name: "Concluídas" });
  const firstProject = sidebar.getByRole("link", { name: "Projeto 1", exact: true });
  await expect(separator).toHaveAttribute("aria-orientation", "horizontal");
  await expect(firstProject).toBeVisible();
  const natural = await value(page, "aria-valuemax");
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural);
  await expect(completed).toBeInViewport();

  // Arrastar para cima dá espaço aos projetos; as páginas fixas passam a rolar.
  const box = (await separator.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 40);
  await page.mouse.move(x, y - 90);
  await page.mouse.up();
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 90);
  await expect(separator).not.toBeFocused();
  await expect(completed).not.toBeInViewport();
  const pages = sidebar.locator(".side-pages");
  await pages.hover();
  await page.mouse.wheel(0, 400);
  await expect(completed).toBeInViewport();
  expect(await sidebar.evaluate((node) => node.scrollTop)).toBe(0);
  await page.screenshot({ path: info.outputPath("split-dragged.png") });

  // O tamanho escolhido volta depois de reabrir.
  await page.reload();
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 90);

  // Teclado: setas ajustam, End leva ao mínimo, Home restaura o padrão.
  await separator.focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 78);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 90);
  await page.keyboard.press("End");
  const min = await value(page, "aria-valuemin");
  expect(min).toBe(76);
  await expect.poll(() => value(page, "aria-valuenow")).toBe(min);
  // A lista de projetos também rola quando não cabe.
  const list = sidebar.locator(".side-scroll");
  expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const focus = await separator.evaluate((element) => {
      const probe = document.createElement("span");
      probe.style.color = getComputedStyle(element).getPropertyValue("--focus");
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return { color, line: getComputedStyle(element, "::before").borderTopColor };
    });
    expect(focus.line).toBe(focus.color);
    await page.screenshot({ path: info.outputPath(`split-${colorScheme}.png`) });
  }
  await page.keyboard.press("Home");
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural);
  expect(await page.evaluate(() => localStorage.getItem("feito:sidebar-pages-height"))).toBeNull();

  // Duplo clique também restaura.
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 12);
  await separator.dblclick();
  await expect.poll(() => value(page, "aria-valuenow")).toBe(natural);

  // A lista de projetos guarda um mínimo quando a janela aperta.
  await page.setViewportSize({ width: 1000, height: 380 });
  await expect.poll(() => value(page, "aria-valuenow")).toBeLessThan(natural);
  expect(await list.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(120);
});

test.describe("toque", () => {
  test.use({ viewport: { width: 900, height: 600 }, hasTouch: true });

  test("arrastar a divisória com o dedo redimensiona", async ({ page }) => {
    await openWithProjects(page);
    const separator = page.getByRole("separator", { name: "Redimensionar páginas e projetos" });
    const natural = await value(page, "aria-valuemax");
    await expect.poll(() => value(page, "aria-valuenow")).toBe(natural);
    const box = (await separator.boundingBox())!;
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const offset of [20, 40, 60]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - offset }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => value(page, "aria-valuenow")).toBe(natural - 60);
  });
});

test.describe("celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("sem menu lateral, não há divisória", async ({ page }) => {
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
    await page.goto("/#/today");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("separator", { name: "Redimensionar páginas e projetos" })).toBeHidden();
  });
});
