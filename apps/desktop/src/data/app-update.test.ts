import { describe, expect, it, vi } from "vitest";
import { versionCompatibility } from "@feito/core/domain/version";
import { createAppUpdate, downloadPercent, serverFirst, updateCheckInterval, type UpdateBridge } from "./app-update";
import type { DesktopStatus } from "./desktop";

const origin = "https://feito.example";
function remote(server: string | null): DesktopStatus {
  return {
    ready: true, active: "server", hasLocal: false, servers: [], sync: "current",
    server: { origin } as DesktopStatus["server"],
    version: { app: "0.11.0-beta", server, compatibility: versionCompatibility("0.11.0-beta", server) },
  };
}

/** Núcleo simulado: o download só termina quando o teste manda. */
function controlledBridge() {
  const downloads: { finish: () => void; fail: () => void; progress: (received: number, total: number | null) => void }[] = [];
  const bridge = {
    check: vi.fn<UpdateBridge["check"]>(async () => "0.12.0-beta"),
    download: vi.fn<UpdateBridge["download"]>((_version, progress) => new Promise<void>((finish, reject) => {
      downloads.push({ finish, fail: () => reject(new Error("rede")), progress });
    })),
    cancel: vi.fn<UpdateBridge["cancel"]>(async () => {}),
    install: vi.fn<UpdateBridge["install"]>(async () => {}),
  };
  return { bridge, downloads };
}

/** Atualização oferecida, com o diálogo aberto e o download em andamento. */
async function downloading() {
  const { bridge, downloads } = controlledBridge();
  const update = createAppUpdate(bridge);
  await update.check();
  update.openDialog("notice");
  const started = update.start();
  await vi.waitFor(() => expect(downloads).toHaveLength(1));
  return { bridge, downloads, update, started };
}

describe("atualização do app", () => {
  it("guarda a versão encontrada e só verifica de novo depois do intervalo", async () => {
    let time = 1_000;
    const { bridge } = controlledBridge();
    const update = createAppUpdate(bridge, () => time);
    expect(update.due()).toBe(true);
    await update.check();
    expect(update.getState()).toMatchObject({ available: "0.12.0-beta", checking: false, failed: false });
    expect(update.due()).toBe(false);
    time += updateCheckInterval;
    expect(update.due()).toBe(true);
  });

  it("mantém o aviso quando uma verificação seguinte falha", async () => {
    const { bridge } = controlledBridge();
    const update = createAppUpdate(bridge);
    await update.check();
    bridge.check.mockRejectedValueOnce(new Error("offline"));
    await update.check();
    expect(update.getState()).toMatchObject({ available: "0.12.0-beta", failed: true });
  });

  it("mostra o progresso e instala em seguida com o diálogo aberto", async () => {
    const { bridge, downloads, update, started } = await downloading();
    expect(bridge.download).toHaveBeenCalledWith("0.12.0-beta", expect.any(Function));
    expect(downloadPercent(update.getState())).toBeNull();
    downloads[0].progress(42, 100);
    expect(update.getState()).toMatchObject({ phase: "downloading", received: 42, total: 100 });
    expect(downloadPercent(update.getState())).toBe(42);
    downloads[0].finish();
    await started;
    expect(bridge.install).toHaveBeenCalledWith("0.12.0-beta");
    expect(update.getState()).toMatchObject({ phase: "installing", dialog: "notice" });
    update.closeDialog();
    expect(update.getState().dialog).toBe("notice");
  });

  it("em segundo plano, espera a pessoa pedir o reinício e mantém a versão baixada", async () => {
    const { bridge, downloads, update, started } = await downloading();
    update.closeDialog();
    downloads[0].finish();
    await started;
    expect(update.getState()).toMatchObject({ phase: "ready", dialog: null });
    expect(bridge.install).not.toHaveBeenCalled();
    bridge.check.mockResolvedValue("0.13.0-beta");
    await update.check();
    expect(update.getState().available).toBe("0.12.0-beta");
    await update.install();
    expect(bridge.install).toHaveBeenCalledWith("0.12.0-beta");
  });

  it("ignora o download cancelado e só começa outro depois do cancelamento", async () => {
    const { bridge, downloads, update, started } = await downloading();
    let cancelled = () => {};
    bridge.cancel.mockReturnValueOnce(new Promise<void>((resolve) => { cancelled = resolve; }));
    update.cancel();
    expect(update.getState()).toMatchObject({ phase: "idle", dialog: "notice", error: null });
    const again = update.start();
    await Promise.resolve();
    expect(bridge.download).toHaveBeenCalledTimes(1);
    cancelled();
    await vi.waitFor(() => expect(downloads).toHaveLength(2));
    downloads[1].progress(10, 100);
    downloads[0].progress(90, 100);
    downloads[0].fail();
    await started;
    expect(update.getState()).toMatchObject({ phase: "downloading", received: 10, error: null });
    downloads[1].finish();
    await again;
    expect(bridge.install).toHaveBeenCalledTimes(1);
  });

  it("guarda onde o download parou e recomeça do zero", async () => {
    const { downloads, update, started } = await downloading();
    downloads[0].progress(62, 100);
    downloads[0].fail();
    await started;
    expect(update.getState()).toMatchObject({ phase: "idle", error: "download", received: 62, total: 100 });
    void update.start();
    expect(update.getState()).toMatchObject({ phase: "downloading", error: null, received: 0, total: null });
  });

  it("tenta instalar de novo sem repetir o download", async () => {
    const { bridge, downloads, update, started } = await downloading();
    bridge.install.mockRejectedValueOnce(new Error("senha recusada"));
    downloads[0].finish();
    await started;
    expect(update.getState()).toMatchObject({ phase: "ready", error: "install" });
    await update.install();
    expect(bridge.install).toHaveBeenCalledTimes(2);
    expect(bridge.download).toHaveBeenCalledTimes(1);
  });

  it("fora do Tauri não consulta nada", async () => {
    const update = createAppUpdate(undefined);
    await update.check();
    expect(update.getState()).toMatchObject({ available: null, checking: false });
    expect(update.due()).toBe(true);
  });
});

describe("servidor antes do app", () => {
  it("pede o servidor na versão secundária nova antes de atualizar", () => {
    expect(serverFirst("0.12.0-beta", remote("0.11.0-beta"))).toEqual({ origin, minimum: "0.12" });
    expect(serverFirst("1.0.0", remote("0.12.0"))).toEqual({ origin, minimum: "1.0" });
  });

  it("libera quando o servidor já chegou à versão ou está à frente", () => {
    expect(serverFirst("0.12.0-beta", remote("0.12.0-beta"))).toBeUndefined();
    expect(serverFirst("0.12.1", remote("0.12.0"))).toBeUndefined();
    expect(serverFirst("0.12.0", remote("1.0.0"))).toBeUndefined();
  });

  it("não depende de servidor no espaço local nem sem versão conhecida", () => {
    expect(serverFirst("0.12.0", { ...remote("0.11.0"), active: "local" })).toBeUndefined();
    expect(serverFirst("0.12.0", { ...remote("0.11.0"), version: undefined })).toBeUndefined();
  });
});
