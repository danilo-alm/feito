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

/**
 * Fração dos quadros rápidos em que a faixa andou. Um quadro de 80 ms ou mais avança uma barra inteira e volta à
 * mesma posição, então só os quadros curtos mostram se o movimento é contínuo: aos saltos, a faixa anda em um de cada cinco.
 */
const movingShare = (target: Locator) => target.evaluate(async (node) => {
  let fast = 0;
  let moved = 0;
  let [previous, last] = [performance.now(), getComputedStyle(node).transform];
  const until = previous + 6_000;
  while (fast < 30 && performance.now() < until) {
    const now = await new Promise<number>(requestAnimationFrame);
    const value = getComputedStyle(node).transform;
    if (now - previous < 40) {
      fast += 1;
      if (value !== last) moved += 1;
    }
    [previous, last] = [now, value];
  }
  return { fast, share: fast ? moved / fast : 0 };
});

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

/** O rótulo do dispositivo falso muda entre builds do Chromium, então a lista vem do teste desde o carregamento. */
async function fakeMicrophones(page: Page) {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => {
      const inputs = (window as unknown as { microphones?: { deviceId: string; label: string }[] }).microphones;
      return inputs ? inputs.map((input) => ({ kind: "audioinput", ...input })) as MediaDeviceInfo[] : original();
    };
  });
}

async function setMicrophones(page: Page, microphones: { deviceId: string; label: string }[]) {
  await page.evaluate((inputs) => {
    Object.assign(window, { microphones: inputs });
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  }, microphones);
}

test("identifica o microfone padrão no menu em janelas largas e estreitas", async ({ page }) => {
  await fakeMicrophones(page);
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
    // A gravação e a reprodução usam relógios reais, além das amostras em quadros do navegador.
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion });
    const recorder = await openTaskWithRecorder(page);
    await recorder.getByRole("button", { name: "Começar a gravar" }).click();
    await expect(recorder.getByRole("timer")).toHaveText("0:04", { timeout: 8_000 });

    const strip = recorder.locator(".rec-wave > div");
    if (reducedMotion === "reduce") expect(await distinctFrames(strip, "transform")).toBe(1);
    else {
      const { fast, share } = await movingShare(strip);
      // Sem quadros curtos, a máquina não permite distinguir os dois movimentos: a medida fica registrada no relatório.
      if (fast >= 5) expect(share).toBeGreaterThanOrEqual(0.8);
      else info.annotations.push({ type: "skip", description: `Onda contínua não medida: só ${fast} quadros rápidos.` });
    }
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
    // Pausado no meio, o destaque só volta a 100% quando a reprodução termina, que demora em máquinas lentas.
    await recorder.getByRole("button", { name: /^Ouvir / }).click();
    await expect(played).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)", { timeout: 20_000 });
    await expect(recorder.getByRole("button", { name: /^Ouvir / })).toBeVisible();
  });
}
