import { describe, expect, it, vi } from "vitest";
import { versionCompatibility } from "@feito/core/domain/version";
import { createAppUpdate, serverFirst, updateCheckInterval } from "./app-update";
import type { DesktopStatus } from "./desktop";

const origin = "https://feito.example";
function remote(server: string | null): DesktopStatus {
  return {
    ready: true, active: "server", hasLocal: false, servers: [], sync: "current",
    server: { origin } as DesktopStatus["server"],
    version: { app: "0.11.0-beta", server, compatibility: versionCompatibility("0.11.0-beta", server) },
  };
}

describe("atualização do app", () => {
  it("guarda a versão encontrada e só verifica de novo depois do intervalo", async () => {
    let time = 1_000;
    const bridge = { check: vi.fn(async () => "0.12.0-beta"), install: vi.fn(async () => {}) };
    const update = createAppUpdate(bridge, () => time);
    expect(update.due()).toBe(true);
    await update.check();
    expect(update.getState()).toMatchObject({ available: "0.12.0-beta", checking: false, failed: false });
    expect(update.due()).toBe(false);
    time += updateCheckInterval;
    expect(update.due()).toBe(true);
  });

  it("mantém o aviso quando uma verificação seguinte falha", async () => {
    const bridge = { check: vi.fn(async () => "0.12.0-beta"), install: vi.fn(async () => {}) };
    const update = createAppUpdate(bridge);
    await update.check();
    bridge.check.mockRejectedValueOnce(new Error("offline"));
    await update.check();
    expect(update.getState()).toMatchObject({ available: "0.12.0-beta", failed: true });
  });

  it("instala a versão mostrada e permite tentar de novo depois de uma falha", async () => {
    const bridge = { check: vi.fn(async () => "0.12.0-beta"), install: vi.fn(async () => { throw new Error("assinatura"); }) };
    const update = createAppUpdate(bridge);
    await update.install();
    expect(bridge.install).not.toHaveBeenCalled();
    await update.check();
    await update.install();
    expect(bridge.install).toHaveBeenCalledWith("0.12.0-beta");
    expect(update.getState()).toMatchObject({ installing: false, installFailed: true });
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
