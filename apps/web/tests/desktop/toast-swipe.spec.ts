import { expect, type Page } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

const TITLE = "Medir a parede";

/** Conclui uma tarefa de hoje: o aviso "Concluída" traz o botão Desfazer. */
async function showToast(page: Page) {
  const workspace = newPortugueseWorkspace();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: workspace.preferences.timezone }).format(new Date());
  const created = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title: TITLE, dueDate: today } });
  expect(created.status).toBeLessThan(400);
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.goto("/#/today");
  await page.getByRole("button", { name: new RegExp(`^Concluir “${TITLE}”`) }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Concluída");
  // Espera a entrada terminar para medir a posição de repouso.
  await toast.evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
  return toast;
}

/** Dedo de verdade (CDP), para valer o `touch-action` e o clique que o navegador gera ao soltar. */
async function finger(page: Page, from: { x: number; y: number }) {
  const session = await page.context().newCDPSession(page);
  let point = from;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  return {
    async move(dy: number, steps = 6) {
      const start = point.y;
      for (let step = 1; step <= steps; step++) {
        point = { x: point.x, y: start + (dy * step) / steps };
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
      }
    },
    lift: () => session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
  };
}

const center = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const task = (page: Page) => page.getByRole("button", { name: new RegExp(`^Concluir “${TITLE}”`) });

test.describe("aviso no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: "no-preference" } });

  test("acompanha o dedo e é jogado para fora ao arrastar para baixo", async ({ page }) => {
    const toast = await showToast(page);
    const resting = (await toast.boundingBox())!;
    const touch = await finger(page, { x: resting.x + 30, y: resting.y + resting.height / 2 });
    await touch.move(40);
    await expect.poll(async () => (await toast.boundingBox())!.y).toBeCloseTo(resting.y + 40, 0);
    // O arremesso é curto: guarda o destino da animação no momento em que o aviso é marcado.
    await toast.evaluate((node) => {
      new MutationObserver(() => {
        const frames = node.getAnimations().flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes());
        document.body.dataset.thrownTo = String(frames.at(-1)?.translate);
      }).observe(node, { attributeFilter: ["inert"] });
    });
    await touch.lift();
    await expect(toast).toHaveCount(0);
    const thrownTo = await page.locator("body").getAttribute("data-thrown-to");
    // Termina abaixo da borda da tela.
    expect(resting.y + Number.parseFloat(thrownTo!.split(" ")[1])).toBeGreaterThan(844);
    // Descartar não desfaz nada.
    await expect(task(page)).toHaveCount(0);
  });

  test("um arraste curto volta ao lugar", async ({ page }) => {
    const toast = await showToast(page);
    const resting = (await toast.boundingBox())!;
    const touch = await finger(page, { x: resting.x + 30, y: resting.y + resting.height / 2 });
    await touch.move(16);
    // Dedo parado: soltar não conta como peteleco.
    await page.waitForTimeout(150);
    await touch.lift();
    await expect.poll(async () => (await toast.boundingBox())!.y).toBeCloseTo(resting.y, 0);
    await expect(toast).toHaveAttribute("data-state", "entered");
  });

  test("não some enquanto o dedo segura", async ({ page }) => {
    await page.clock.install();
    const toast = await showToast(page);
    const touch = await finger(page, center((await toast.boundingBox())!));
    await page.clock.runFor(10_000);
    await expect(toast).toHaveAttribute("data-state", "entered");
    await touch.lift();
    await page.clock.runFor(10_000);
    await expect(toast).toHaveCount(0);
  });

  test("arrastar a partir do botão descarta sem desfazer, e tocar nele desfaz", async ({ page }) => {
    const toast = await showToast(page);
    const undo = toast.getByRole("button", { name: "Desfazer" });
    const touch = await finger(page, center((await undo.boundingBox())!));
    await touch.move(40);
    await touch.lift();
    await expect(toast).toHaveCount(0);
    await expect(task(page)).toHaveCount(0);

    await page.reload();
    const again = await showToast(page);
    await again.getByRole("button", { name: "Desfazer" }).tap();
    await expect(task(page)).toBeVisible();
  });
});
