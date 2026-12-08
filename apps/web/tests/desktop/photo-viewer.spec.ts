import { expect } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import type { StoredAttachment } from "../../../desktop/src/data/attachments";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const viewport of [{ width: 1000, height: 700 }, { width: 375, height: 700 }]) {
  test(`o detalhe longo e a foto aberta cabem abaixo da barra de título (${viewport.width}px)`, async ({ page }, info) => {
    await page.setViewportSize(viewport);
    const created = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/tasks", body: { title: "Fachada", description: "Uma linha.\n\n".repeat(60) },
    });
    const task = created.body as TaskDetail;
    const photos = ["frente.png", "fundos.png"].map((name, index): StoredAttachment => ({
      id: `00000000-0000-4000-8000-00000000000${index}`, taskId: task.id, name, contentType: "image/png",
      size: 1_400_000, durationMs: null, thumbnail: null, createdAt: `2026-01-01T00:00:0${index}.000Z`,
    }));
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
    await page.addInitScript((photos) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke;
      internals.invoke = async (command, args) => {
        if (command === "list_local_attachments") return photos;
        if (command !== "read_local_attachment") return invoke(command, args);
        const landscape = (args as { id: string }).id === photos[1].id;
        const canvas = new OffscreenCanvas(landscape ? 1600 : 1200, landscape ? 1200 : 1600);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#88aacc";
        context.fillRect(0, 0, canvas.width, canvas.height);
        return (await canvas.convertToBlob()).arrayBuffer();
      };
    }, photos);
    await page.goto(`/#/inbox?task=${task.id}`);

    const titlebar = (await page.locator(".tb").boundingBox())!;
    const fits = async (dialog: ReturnType<typeof page.locator>) => {
      const box = (await dialog.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(titlebar.y + titlebar.height);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    };
    const open = page.getByRole("button", { name: "Abrir frente.png" });
    await expect(open).toBeVisible();
    await fits(page.getByRole("dialog"));
    // Os controles do app na barra ficam sob o mesmo véu da página.
    const veil = () => page.locator(".tb").evaluate((bar) => {
      const { opacity, backdropFilter, backgroundColor } = getComputedStyle(bar, "::after");
      return { opacity, backdropFilter, backgroundColor };
    });
    const scrim = await page.locator(".dialog-wrap .scrim").evaluate((node) => {
      const { backdropFilter, backgroundColor } = getComputedStyle(node);
      return { opacity: "1", backdropFilter, backgroundColor };
    });
    await expect.poll(veil).toEqual(scrim);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: info.outputPath(`tarefa-${colorScheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: "light" });

    await open.click();
    const viewer = page.locator(".photo-viewer");
    await expect(viewer.getByRole("img", { name: "frente.png" })).toBeVisible();
    await fits(viewer);
    await page.screenshot({ path: info.outputPath("foto.png") });
    if (viewport.width < 600) {
      for (const name of ["frente.png", "fundos.png"]) {
        const image = viewer.getByRole("img", { name });
        const zoom = viewer.getByRole("toolbar", { name: "Zoom" });
        await expect(image).toBeVisible();
        await expect(zoom).toBeVisible();
        const imageBox = (await image.boundingBox())!;
        for (const control of [zoom, viewer.getByRole("button", { name: "Foto anterior" }), viewer.getByRole("button", { name: "Próxima foto" })]) {
          expect((await control.boundingBox())!.y).toBeGreaterThanOrEqual(imageBox.y + imageBox.height);
        }
        const close = (await viewer.getByRole("button", { name: "Fechar (Esc)" }).boundingBox())!;
        expect(close.y + close.height).toBeLessThanOrEqual(imageBox.y);
        if (name === "frente.png") await viewer.getByRole("button", { name: "Próxima foto" }).click();
      }
    }
    // Um clique real falha se a barra cobrir o botão.
    await viewer.getByRole("button", { name: "Fechar (Esc)" }).click();
    await expect(viewer).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.locator(".dialog-wrap")).toHaveCount(0);
    await expect.poll(async () => (await veil()).opacity).toBe("0");
  });
}
