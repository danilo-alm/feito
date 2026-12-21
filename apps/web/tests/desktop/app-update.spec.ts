import { expect, type Page } from "@playwright/test";
import { mockDesktop, newPortugueseWorkspace, openSettingsSection, test } from "./fixtures";

type Updater = {
  progress: (received: number, total: number | null) => void;
  finish: () => void;
  fail: () => void;
  failInstall: () => void;
  calls: string[];
};

const MB = 1024 * 1024;

/** O núcleo simulado oferece a versão 99.0.0; o teste controla o download e a instalação. */
async function openWithUpdate(page: Page) {
  await mockDesktop(page, { generation: 1, value: { version: 1, active: "local", local: newPortugueseWorkspace() } });
  await page.addInitScript(() => {
    const target = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> };
      updater: Updater;
    };
    const invoke = target.__TAURI_INTERNALS__.invoke;
    const updater: Updater = { progress: () => {}, finish: () => {}, fail: () => {}, failInstall: () => {}, calls: [] };
    target.updater = updater;
    target.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === "check_app_update") return { version: "99.0.0", protocol: 1 };
      if (!command.endsWith("_app_update")) return invoke(command, args);
      updater.calls.push(command);
      if (command === "cancel_app_update") return;
      return new Promise<void>((resolve, reject) => {
        if (command === "install_app_update") {
          updater.failInstall = () => reject("instalação");
          return;
        }
        const channel = args?.onProgress as { onmessage: (value: { received: number; total: number | null }) => void };
        updater.progress = (received, total) => channel.onmessage({ received, total });
        updater.finish = resolve;
        updater.fail = () => reject("rede");
      });
    };
  });
  await page.goto("/#/settings");
  await openSettingsSection(page, "Geral");
  await page.getByRole("button", { name: "Verificar atualização" }).click();
  await expect(notice(page)).toBeVisible();
}

const notice = (page: Page) => page.locator(".update-notice");
const dialog = (page: Page) => page.getByRole("dialog");
const act = (page: Page, action: "finish" | "fail" | "failInstall") =>
  page.evaluate((name) => (window as unknown as { updater: Updater }).updater[name](), action);
const progress = (page: Page, received: number, total: number | null) =>
  page.evaluate(([done, size]) => (window as unknown as { updater: Updater }).updater.progress(done!, size), [received, total]);
const calls = (page: Page) => page.evaluate(() => (window as unknown as { updater: Updater }).updater.calls);

async function startDownload(page: Page) {
  await notice(page).click();
  await dialog(page).getByRole("button", { name: "Atualizar e reiniciar" }).click();
  await expect.poll(() => calls(page)).toContain("download_app_update");
}

test("o diálogo mostra o progresso e instala ao terminar", async ({ page }) => {
  await openWithUpdate(page);
  await startDownload(page);
  await expect(dialog(page)).toHaveAccessibleName("Baixando o Feito 99.0.0");
  const bar = dialog(page).getByRole("progressbar", { name: "Progresso da atualização" });
  await expect(bar).not.toHaveAttribute("aria-valuenow");
  await progress(page, 38.5 * MB, 92 * MB);
  await expect(bar).toHaveAttribute("aria-valuenow", "41");
  await expect(dialog(page).getByText("38,5 MB de 92 MB")).toBeVisible();
  await act(page, "finish");
  await expect(dialog(page)).toHaveAccessibleName("Instalando o Feito 99.0.0");
  await expect(dialog(page)).toBeFocused();
  await expect(dialog(page).getByRole("button")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeVisible();
  await act(page, "failInstall");
  await expect(dialog(page).getByRole("alert")).toHaveText("A instalação não terminou. Tente de novo.");
  await dialog(page).getByRole("button", { name: "Tentar de novo" }).click();
  await expect(dialog(page)).toHaveAccessibleName("Instalando o Feito 99.0.0");
  expect(await calls(page)).toEqual(["download_app_update", "install_app_update", "install_app_update"]);
});

for (const width of [1180, 390]) {
  test(`em segundo plano, o botão do canto acompanha o download e espera o reinício (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openWithUpdate(page);
    await startDownload(page);
    await dialog(page).getByRole("button", { name: "Continuar usando" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await progress(page, 50, 100);
    await expect(notice(page)).toHaveAccessibleName("Baixando a atualização: 50%");
    await expect(page.getByRole("button", { name: "Ver progresso" })).toBeVisible();
    await act(page, "finish");
    await expect(notice(page)).toHaveAccessibleName("Reiniciar para atualizar");
    await expect(notice(page)).toBeInViewport({ ratio: 1 });
    expect(await calls(page)).toEqual(["download_app_update"]);
    await notice(page).click();
    await expect(dialog(page)).toHaveAccessibleName("Instalando o Feito 99.0.0");
    expect(await calls(page)).toEqual(["download_app_update", "install_app_update"]);
  });
}

test("cancelar volta à oferta, e a falha diz onde o download parou", async ({ page }) => {
  await openWithUpdate(page);
  await startDownload(page);
  await dialog(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog(page)).toHaveAccessibleName("Atualizar o Feito");
  await dialog(page).getByRole("button", { name: "Atualizar e reiniciar" }).click();
  await expect.poll(() => calls(page)).toEqual(["download_app_update", "cancel_app_update", "download_app_update"]);
  await dialog(page).getByRole("button", { name: "Continuar usando" }).click();
  await progress(page, 62, 100);
  await act(page, "fail");
  await expect(notice(page)).toHaveAccessibleName("Não foi possível atualizar");
  await notice(page).click();
  await expect(dialog(page).getByText("Parou em 62%")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(notice(page)).toHaveAccessibleName("Nova versão disponível");
});
