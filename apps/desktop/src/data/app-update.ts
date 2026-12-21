import { parseVersion, versionCompatibility } from "@feito/core/domain/version";
import type { DesktopStatus } from "./desktop";

/** Comandos nativos do atualizador. O manifesto das releases diz se há uma versão mais nova. */
export type UpdateBridge = {
  check: () => Promise<string | null>;
  /** Baixa o pacote e confere a assinatura, sem instalar. `total` é nulo quando o tamanho é desconhecido. */
  download: (version: string, onProgress: (received: number, total: number | null) => void) => Promise<void>;
  cancel: () => Promise<void>;
  /** Instala o pacote baixado e reinicia o app. Só volta em caso de falha. */
  install: (version: string) => Promise<void>;
};

export type AppUpdateState = {
  /** Versão mais nova publicada, se houver. */
  available: string | null;
  checking: boolean;
  /** A última verificação falhou. */
  failed: boolean;
  checkedAt?: number;
  /** `ready`: o pacote já foi baixado e espera a pessoa pedir o reinício. */
  phase: "idle" | "downloading" | "ready" | "installing";
  received: number;
  total: number | null;
  /** Etapa da última tentativa que falhou. */
  error: "download" | "install" | null;
  /** De onde o diálogo foi aberto. Fechado durante o download, a atualização segue em segundo plano. */
  dialog: "notice" | "settings" | null;
};

export const updateCheckInterval = 60 * 60 * 1000;

/** Porcentagem inteira do download, ou nulo enquanto o tamanho é desconhecido. */
export const downloadPercent = ({ received, total }: Pick<AppUpdateState, "received" | "total">) =>
  total ? Math.min(100, Math.floor((received / total) * 100)) : null;

export function createAppUpdate(bridge: UpdateBridge | undefined, now = Date.now) {
  let state: AppUpdateState = {
    available: null, checking: false, failed: false,
    phase: "idle", received: 0, total: null, error: null, dialog: null,
  };
  // Cada download tem um número: o que foi cancelado não mexe mais no estado.
  let run = 0;
  let cancelling = Promise.resolve();
  const listeners = new Set<() => void>();
  const set = (next: Partial<AppUpdateState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  async function install() {
    const version = state.available;
    if (!bridge || !version || state.phase !== "ready") return;
    set({ phase: "installing", error: null, dialog: state.dialog ?? "notice" });
    try {
      await bridge.install(version);
    } catch {
      set({ phase: "ready", error: "install" });
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** A verificação automática espera o intervalo; a pedida pela pessoa sempre consulta. */
    due: () => state.checkedAt === undefined || now() - state.checkedAt >= updateCheckInterval,
    async check() {
      // Com um pacote baixando ou pronto, a versão oferecida não muda.
      if (!bridge || state.checking || state.phase !== "idle") return;
      set({ checking: true });
      try {
        const available = await bridge.check();
        // O download pode ter começado durante a consulta: ele segue com a versão que a pessoa viu.
        set({ checking: false, failed: false, checkedAt: now(), ...(state.phase === "idle" && { available }) });
      } catch {
        // Mantém a versão já encontrada: uma rede instável não apaga o aviso.
        set({ checking: false, failed: true, checkedAt: now() });
      }
    },
    openDialog(from: "notice" | "settings") {
      set({ dialog: from });
    },
    closeDialog() {
      if (state.phase !== "installing") set({ dialog: null, error: null });
    },
    /** Baixa e, com o diálogo ainda aberto, instala em seguida. Fechado, espera a pessoa reiniciar. */
    async start() {
      const version = state.available;
      if (!bridge || !version || state.phase !== "idle") return;
      const current = ++run;
      set({ phase: "downloading", received: 0, total: null, error: null });
      try {
        await cancelling;
        if (current !== run) return;
        await bridge.download(version, (received, total) => {
          if (current === run && state.phase === "downloading") set({ received, total });
        });
      } catch {
        if (current === run) set({ phase: "idle", error: "download" });
        return;
      }
      if (current !== run) return;
      set({ phase: "ready" });
      if (state.dialog) await install();
    },
    cancel() {
      if (!bridge || state.phase !== "downloading") return;
      run += 1;
      set({ phase: "idle" });
      // O próximo download espera o cancelamento, para não ser interrompido por ele.
      cancelling = bridge.cancel().catch(() => undefined);
    },
    install,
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
