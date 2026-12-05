import { expect } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

for (const detailed of [false, true]) {
  test(`guarda a miniatura da captura colada ${detailed ? "quando o JPEG fica grande" : "sem createImageBitmap"}`, async ({ page }) => {
    const created = await handleLocal(newPortugueseWorkspace(), {
      method: "POST", path: "/tasks", body: { title: "Capturas" },
    });
    const task = created.body as TaskDetail;
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
    if (!detailed) {
      await page.addInitScript(() => Object.defineProperty(window, "createImageBitmap", { value: undefined }));
      await page.setViewportSize({ width: 390, height: 700 });
    }
    await page.goto(`/#/inbox?task=${task.id}`);

    const dialog = page.getByRole("dialog", { name: "Capturas" });
    await expect(dialog).toBeVisible();
    const title = dialog.getByRole("textbox", { name: "Título", exact: true });
    if (detailed) await title.focus();
    else {
      await dialog.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await expect(page.locator("body")).toBeFocused();
    }
    const target = detailed ? title : page.locator("body");
    await target.evaluate(async (element, detailed) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });
      const context = canvas.getContext("2d")!;
      if (detailed) {
        // Pixels determinísticos que excedem o limite do JPEG nas dimensões padrão.
        const pixels = context.createImageData(canvas.width, canvas.height);
        let seed = 42;
        for (let offset = 0; offset < pixels.data.length; offset++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          pixels.data[offset] = offset % 4 === 3 ? 255 : seed >>> 24;
        }
        context.putImageData(pixels, 0, 0);
      }
      const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([png], "captura.png", { type: "image/png" }));
      element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }, detailed);

    const preview = dialog.getByRole("button", { name: "Abrir captura.png" }).locator("img");
    await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    const src = await preview.getAttribute("src");
    const prefix = "data:image/jpeg;base64,";
    expect(src).toMatch(/^data:image\/jpeg;base64,\/9j\//);
    expect(src!.slice(prefix.length).length).toBeLessThanOrEqual(32_768);
  });
}
