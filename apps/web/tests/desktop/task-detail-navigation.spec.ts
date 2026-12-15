import { expect, type Locator } from "@playwright/test";
import { handleLocal } from "../../../desktop/src/data/local";
import type { TaskDetail } from "@feito/core/types";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ reducedMotion: "no-preference" });

const height = (dialog: Locator) => dialog.evaluate((node) => (node as HTMLElement).offsetHeight);

// No celular as setas ficam no menu ⋯, como no app: o teste do menu está mais abaixo.
for (const width of [1180]) {
  test(`troca de tarefa reaproveita o detalhe e anima a altura em ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: width === 390 ? "dark" : "light" });
    await page.addInitScript(() => localStorage.setItem("feito:show-scrollbars", "true"));
    const first = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/tasks", body: { title: "Tarefa breve", description: "Um parágrafo." },
    });
    const second = await handleLocal(first.workspace, {
      method: "POST", path: "/tasks", body: {
        title: "Tarefa longa", description: Array.from({ length: 12 }, (_, index) => `Parágrafo ${index + 1}.`).join("\n\n"),
      },
    });
    expect(second.status).toBe(201);
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: second.workspace } });
    await page.goto("/#/inbox");
    await page.getByRole("main").locator(".t-title").getByText("Tarefa breve", { exact: true }).click();
    const dialog = page.getByRole("dialog");
    const title = dialog.getByRole("textbox", { name: "Título", exact: true });
    await expect(title).toHaveValue("Tarefa breve");
    await expect(dialog.locator("..")).toHaveAttribute("data-state", "entered");
    const initialHeight = await height(dialog);
    const originalTitle = await title.elementHandle();
    const originalDialog = await dialog.elementHandle();
    const next = dialog.getByRole("button", { name: "Mostrar próxima tarefa" });
    const previous = dialog.getByRole("button", { name: "Mostrar tarefa anterior" });
    await expect(next).toBeEnabled();
    await expect(previous).toBeDisabled();

    // Segura a primeira leitura da próxima tarefa para observar o estado durante a troca.
    await page.evaluate((id) => {
      const { __TAURI_INTERNALS__: bridge } = window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args?: { id?: string }) => Promise<unknown> };
      };
      const invoke = bridge.invoke;
      const gate = new Promise<void>((resolve) => document.addEventListener("release-task-read", () => resolve(), { once: true }));
      bridge.invoke = async (command, args) => {
        if (command === "read_workspace_context" && args?.id === id) await gate;
        return invoke(command, args);
      };
    }, (second.body as TaskDetail).id);

    await dialog.evaluate((node) => {
      new MutationObserver(() => {
        const resize = node.getAnimations().find(({ effect }) =>
          effect instanceof KeyframeEffect && effect.getKeyframes().some((frame) => "height" in frame));
        const frames = (resize?.effect as KeyframeEffect | undefined)?.getKeyframes();
        node.dataset.resizeHeights = frames?.map(({ height }) => height).join(",") ?? "";
        if (resize) node.dataset.resizeScrollbar = getComputedStyle(node).scrollbarWidth;
        const sidebar = node.querySelector(".d-side");
        if (resize?.effect && sidebar && frames && parseFloat(String(frames[0].height)) > parseFloat(String(frames[1].height))) {
          // Meça o fundo da lateral enquanto o diálogo ainda está mais alto que o conteúdo novo.
          const time = resize.currentTime ?? 0;
          resize.currentTime = Number(resize.effect.getTiming().duration) / 2;
          const bottom = node.getBoundingClientRect().bottom - parseFloat(getComputedStyle(node).borderBottomWidth);
          node.dataset.sidebarBottomGap = String(Math.abs(bottom - sidebar.getBoundingClientRect().bottom));
          resize.currentTime = time;
        }
      }).observe(node, { attributes: true, attributeFilter: ["aria-label"] });
    });

    // Setas no título focado sem edição navegam. Com edição iniciada, ficam no campo.
    await title.click();
    await page.keyboard.press("ArrowDown");
    await expect(title).toHaveValue("Tarefa breve");
    if (width === 390) await expect(dialog.getByRole("heading", { name: "Editar tarefa" })).toBeVisible();
    else await expect(next).toBeEnabled();
    await title.press("Escape");
    await title.focus();
    await page.keyboard.press("ArrowDown");
    const body = dialog.locator(".task-detail-body");
    await expect(body).toHaveAttribute("inert", "");
    await expect(next).toBeDisabled();
    await expect(previous).toBeEnabled();
    await expect(body.locator("#detail-title")).toHaveValue("Tarefa breve");
    expect(await height(dialog)).toBe(initialHeight);

    // Voltar antes da resposta mantém a primeira tarefa. A solicitação seguinte ainda pode abri-la.
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Fechar (Esc)" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(title).toHaveValue("Tarefa breve");
    await next.click();
    await expect(body).toHaveAttribute("inert", "");
    await page.evaluate(() => document.dispatchEvent(new Event("release-task-read")));
    await expect(title).toHaveValue("Tarefa longa");
    expect(await dialog.evaluate((node, original) => node === original, originalDialog)).toBe(true);
    expect(await title.evaluate((node, original) => node === original, originalTitle)).toBe(true);
    const heights = (await dialog.getAttribute("data-resize-heights"))?.split(",").map(parseFloat);
    expect(heights?.[0]).toBe(initialHeight);
    expect(heights?.[1]).toBeGreaterThan(initialHeight);
    await expect(dialog).toHaveAttribute("data-resize-scrollbar", "none");
    await expect(dialog).toHaveCSS("scrollbar-width", "auto");
    const settledHeight = await height(dialog);
    expect(settledHeight).toBeGreaterThan(initialHeight);

    await page.keyboard.press("ArrowUp");
    await expect(title).toHaveValue("Tarefa breve");
    await expect(dialog).toHaveAttribute("data-resize-heights", `${settledHeight}px,${initialHeight}px`);
    if (width === 1180) {
      const gap = await dialog.getAttribute("data-sidebar-bottom-gap");
      expect(gap).not.toBeNull();
      expect(Number(gap)).toBeLessThan(1);
    }
    await expect.poll(() => height(dialog)).toBe(initialHeight);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await next.click();
    await expect(title).toHaveValue("Tarefa longa");
    await expect(dialog).toHaveAttribute("data-resize-heights", "");
    await expect(dialog).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
}

test("anima a altura mesmo quando a troca chega no fim exato da animação anterior", async ({ page }) => {
  const first = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Tarefa breve" } });
  const second = await handleLocal(first.workspace, {
    method: "POST", path: "/tasks", body: {
      title: "Tarefa longa", description: Array.from({ length: 12 }, (_, index) => `Parágrafo ${index + 1}.`).join("\n\n"),
    },
  });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: second.workspace } });
  await page.goto("/#/inbox");
  await page.getByRole("main").locator(".t-title").getByText("Tarefa breve", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("textbox", { name: "Título", exact: true });
  await expect(title).toHaveValue("Tarefa breve");
  await expect(dialog.locator("..")).toHaveAttribute("data-state", "entered");
  const shortHeight = await height(dialog);

  // A animação já acabou, mas o evento `finish` só chega no quadro seguinte: a troca entra entre os dois.
  const frames = await dialog.evaluate(async (node) => {
    const resize = () => node.getAnimations().find(({ effect }) =>
      effect instanceof KeyframeEffect && effect.getKeyframes().some((frame) => "height" in frame));
    const press = (key: string) => node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    press("ArrowDown");
    while (!resize()) await new Promise(requestAnimationFrame);
    const growing = resize()!;
    const targetHeight = (growing.effect as KeyframeEffect).getKeyframes().at(-1)?.height;
    growing.currentTime = Number(growing.effect!.getTiming().duration);
    press("ArrowUp");
    for (let turn = 0; turn < 20 && node.getAttribute("aria-label") !== "Tarefa breve"; turn += 1) await Promise.resolve();
    const shrinking = resize();
    return { targetHeight, heights: (shrinking?.effect as KeyframeEffect | undefined)?.getKeyframes().map((frame) => frame.height) };
  });
  expect(parseFloat(String(frames.targetHeight))).toBeGreaterThan(shortHeight);
  expect(frames.heights).toEqual([frames.targetHeight, `${shortHeight}px`]);
});

test("no celular a tarefa anterior e a próxima ficam no menu ⋯ e trocam no mesmo detalhe", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Tarefa breve" } });
  const second = await handleLocal(first.workspace, { method: "POST", path: "/tasks", body: { title: "Tarefa longa" } });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: second.workspace } });
  await page.goto("/#/inbox");
  await page.getByRole("main").locator(".t-title").getByText("Tarefa breve", { exact: true }).click();
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("textbox", { name: "Título", exact: true });
  await expect(title).toHaveValue("Tarefa breve");
  // O cabeçalho do celular tem só o ✕ e o ⋯.
  await expect(dialog.getByRole("button", { name: "Mostrar próxima tarefa" })).toHaveCount(0);
  const original = await title.elementHandle();

  await dialog.getByRole("button", { name: "Ações da tarefa" }).click();
  await expect(page.getByRole("menuitem", { name: "Mostrar tarefa anterior" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Mostrar próxima tarefa" }).click();
  await expect(title).toHaveValue("Tarefa longa");
  expect(await title.evaluate((node, element) => node === element, original)).toBe(true);

  await dialog.getByRole("button", { name: "Ações da tarefa" }).click();
  await expect(page.getByRole("menuitem", { name: "Mostrar próxima tarefa" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Mostrar tarefa anterior" }).click();
  await expect(title).toHaveValue("Tarefa breve");
});
