import { parseVersion, versionCompatibility } from "@feito/core/domain/version";
import type { DesktopStatus } from "./desktop";

/** Comandos nativos do atualizador. O manifesto das releases diz se há uma versão mais nova. */
export type UpdateBridge = {
  check: () => Promise<string | null>;
  /** Baixa, confere a assinatura, instala e reinicia o app. Só volta em caso de falha. */
  install: (version: string) => Promise<void>;
};

export type AppUpdateState = {
  /** Versão mais nova publicada, se houver. */
  available: string | null;
  checking: boolean;
  /** A última verificação falhou. */
  failed: boolean;
  installing: boolean;
  installFailed: boolean;
  checkedAt?: number;
};

export const updateCheckInterval = 60 * 60 * 1000;

export function createAppUpdate(bridge: UpdateBridge | undefined, now = Date.now) {
  let state: AppUpdateState = { available: null, checking: false, failed: false, installing: false, installFailed: false };
  const listeners = new Set<() => void>();
  const set = (next: Partial<AppUpdateState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** A verificação automática espera o intervalo; a pedida pela pessoa sempre consulta. */
    due: () => state.checkedAt === undefined || now() - state.checkedAt >= updateCheckInterval,
    async check() {
      if (!bridge || state.checking || state.installing) return;
      set({ checking: true });
      try {
        const available = await bridge.check();
        set({ available, checking: false, failed: false, checkedAt: now() });
      } catch {
        // Mantém a versão já encontrada: uma rede instável não apaga o aviso.
        set({ checking: false, failed: true, checkedAt: now() });
      }
    },
    async install() {
      const version = state.available;
      if (!bridge || !version || state.installing) return;
      set({ installing: true, installFailed: false });
      try {
        await bridge.install(version);
      } catch {
        set({ installing: false, installFailed: true });
      }
    },
  };
}

export type AppUpdate = ReturnType<typeof createAppUpdate>;

/**
 * Num espaço sincronizado, o servidor precisa chegar primeiro à versão nova: um app à frente
 * pode enviar o que o servidor ainda não entende. O espaço local não depende de servidor.
 */
export function serverFirst(next: string, status: DesktopStatus): { origin: string; minimum: string } | undefined {
  const server = status.active === "server" ? status.version?.server : undefined;
  const origin = status.server?.origin;
  const target = parseVersion(next);
  if (!server || !origin || !target) return undefined;
  const compatibility = versionCompatibility(next, server);
  if (compatibility.status === "compatible") return undefined;
  if (compatibility.status === "incompatible" && compatibility.update === "app") return undefined;
  return { origin, minimum: `${target.major}.${target.minor}` };
}
