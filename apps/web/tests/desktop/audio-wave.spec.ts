import { expect, type Locator } from "@playwright/test";
import type { TaskDetail } from "@feito/core/types";
import { handleLocal } from "../../../desktop/src/data/local";
import { mockDesktop, newPortugueseWorkspace, test } from "./fixtures";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

/** Lê um estilo em 40 quadros seguidos e conta quantos valores diferentes apareceram. */
const distinctFrames = (target: Locator, property: "transform" | "clipPath") => target.evaluate(async (node, property) => {
  const values = new Set<string>();
  for (let frame = 0; frame < 40; frame += 1) {
    await new Promise(requestAnimationFrame);
    values.add(getComputedStyle(node)[property]);
  }
  return values.size;
}, property);

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a onda da gravação e o destaque da reprodução são contínuos (${reducedMotion})`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion });
    const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Áudio" } });
    await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
    await page.addInitScript(() => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke;
      internals.invoke = async (command, args) => command === "list_local_attachments" ? [] : invoke(command, args);
    });
    await page.goto(`/#/inbox?task=${(created.body as TaskDetail).id}`);
    await page.getByRole("button", { name: "Anexar arquivo", exact: true }).click();
    await page.getByRole("menuitem", { name: "Gravar áudio" }).click();
    const recorder = page.getByRole("dialog", { name: "Gravar áudio", exact: true });
    await recorder.getByRole("button", { name: "Começar a gravar" }).click();
    await expect(recorder.getByRole("timer")).toHaveText("0:04", { timeout: 8_000 });

    const strip = recorder.locator(".rec-wave > div");
    const moved = await distinctFrames(strip, "transform");
    if (reducedMotion === "reduce") expect(moved).toBe(1);
    else expect(moved).toBeGreaterThan(20);
    await page.screenshot({ path: info.outputPath("gravando.png") });

    await recorder.getByRole("button", { name: "Pausar" }).click();
    await expect(recorder.getByRole("heading", { name: "Gravação pausada" })).toBeVisible();
    expect(await distinctFrames(strip, "transform")).toBe(1);
    await recorder.getByRole("button", { name: "Parar" }).click();

    await recorder.getByRole("button", { name: /^Ouvir / }).click();
    const played = recorder.locator(".at-bars.played");
    await expect.poll(() => recorder.getByRole("slider").inputValue().then(Number)).toBeGreaterThan(0);
    expect(await distinctFrames(played, "clipPath")).toBeGreaterThan(20);
    await page.screenshot({ path: info.outputPath("tocando.png") });
    await recorder.getByRole("button", { name: /^Pausar / }).click();
    expect(await distinctFrames(played, "clipPath")).toBe(1);
    // No fim, o destaque volta ao começo.
    await recorder.getByRole("button", { name: /^Ouvir / }).click();
    await expect(recorder.getByRole("button", { name: /^Ouvir / })).toBeVisible({ timeout: 10_000 });
    await expect(played).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)");
  });
}
