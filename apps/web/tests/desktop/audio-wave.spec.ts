import { expect, type Locator, type Page } from "@playwright/test";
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

async function openRecorder(page: Page) {
  await page.getByRole("button", { name: /^(Anexar|Anexar arquivo)$/ }).click();
  await page.getByRole("menuitem", { name: "Gravar áudio" }).click();
  return page.getByRole("dialog", { name: "Gravar áudio", exact: true });
}

async function openTaskWithRecorder(page: Page) {
  const created = await handleLocal(newPortugueseWorkspace(), { method: "POST", path: "/tasks", body: { title: "Áudio" } });
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: created.workspace } });
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = async (command, args) => command === "list_local_attachments" ? [] : invoke(command, args);
  });
  await page.goto(`/#/inbox?task=${(created.body as TaskDetail).id}`);
  return openRecorder(page);
}

/** O rótulo do dispositivo falso muda entre builds do Chromium, então a lista vem do teste. */
async function setMicrophones(page: Page, microphones: { deviceId: string; label: string }[]) {
  await page.evaluate((inputs) => {
    navigator.mediaDevices.enumerateDevices = async () => inputs.map((input) => ({ kind: "audioinput", ...input })) as MediaDeviceInfo[];
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  }, microphones);
}

test("identifica o microfone padrão no menu em janelas largas e estreitas", async ({ page }) => {
  const recorder = await openTaskWithRecorder(page);
  const choice = recorder.getByRole("button", { name: /^Microfone/ });
  const menu = page.getByRole("listbox", { name: "Microfone" });
  // O Chromium repete o dispositivo padrão com um prefixo traduzido.
  await setMicrophones(page, [
    { deviceId: "default", label: "Padrão - Microfone interno" },
    { deviceId: "usb", label: "Microfone USB" },
    { deviceId: "internal", label: "Microfone interno" },
  ]);
  await expect(choice).toContainText("Padrão do sistema (Microfone interno)");
  await choice.click();
  await expect(menu.getByRole("option")).toHaveText(["Padrão do sistema (Microfone interno)", "Microfone USB", "Microfone interno"]);
  await expect(menu.getByRole("option", { name: "Padrão do sistema (Microfone interno)", selected: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await recorder.getByRole("button", { name: "Fechar", exact: true }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await openRecorder(page);
  // Nos outros navegadores, o dispositivo padrão é o primeiro da lista.
  await setMicrophones(page, [{ deviceId: "usb", label: "Microfone USB" }, { deviceId: "internal", label: "Microfone interno" }]);
  await expect(choice).toContainText("Padrão do sistema (Microfone USB)");
  await choice.click();
  await expect(menu.getByRole("option", { name: "Padrão do sistema (Microfone USB)", selected: true })).toBeInViewport({ ratio: 1 });

  await setMicrophones(page, [{ deviceId: "usb", label: "" }]);
  await expect(menu.getByRole("option", { name: "Padrão do sistema", exact: true, selected: true })).toBeVisible();
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a onda da gravação e o destaque da reprodução são contínuos (${reducedMotion})`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion });
    const recorder = await openTaskWithRecorder(page);
    await recorder.getByRole("button", { name: "Começar a gravar" }).click();
    await expect(recorder.getByRole("timer")).toHaveText("0:04", { timeout: 8_000 });

    const strip = recorder.locator(".rec-wave > div");
    const moved = await distinctFrames(strip, "transform");
    if (reducedMotion === "reduce") expect(moved).toBe(1);
    // Aos saltos, a faixa fica sempre na mesma posição. Com a máquina ocupada, um quadro dura quase uma barra e poucas posições mudam.
    else expect(moved).toBeGreaterThan(4);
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
