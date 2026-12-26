import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { ApiFailure } from "@feito/ui/client/api";
import { DEFAULT_LOCALE, knownLocale } from "@feito/ui/client/locale";
import { clearCache, invalidate } from "@feito/ui/client/store";
import { memoryCopies } from "./attachment-copies";
import { createAppUpdate, type AvailableUpdate } from "./app-update";
import { createDesktop, type Bridge } from "./desktop";
import { memoryDesktopBridge } from "./memory-bridge";

const nativeBridge: Bridge = {
  readMeta: () => invoke("read_meta"),
  writeSpace: (generation, update) => invoke("write_space", { generation, update }),
  readLayer: (selection, layer) => invoke("read_layer", { selection, layer }),
  readLocalLayer: () => invoke("read_local_layer"),
  reset: () => invoke("reset_workspace"),
  recoveryKey: {
    exists: () => invoke("has_recovery_key"),
    create: () => invoke("create_recovery_key"),
    open: (code) => invoke("open_with_recovery_key", { code }),
  },
  readContext: (selection, kind, id) => invoke("read_workspace_context", { selection, kind, id }),
  readScope: (request) => invoke("read_scope", { request }),
  commitChanges: (commit) => invoke("commit_changes", { commit }),
  reconcileReplica: (request) => invoke("reconcile_replica", { request }),
  applyReplay: (commit) => invoke("apply_replay", { commit }),
  markSent: (selection, id) => invoke("mark_operation_sent", { selection, id }),
  request: (origin, method, path, body, upload) => invoke("server_request", { origin, method, path, body, upload }),
  // O arquivo vai como bytes; em JSON ele ocuparia várias vezes o tamanho original.
  uploadAttachment: async (origin, taskId, file, { id, name, contentType, durationMs }) =>
    invoke("upload_attachment", new Uint8Array(await file.arrayBuffer()), { headers: {
      "x-origin": origin, "x-task-id": taskId, "x-attachment-id": id, "x-file-name": name, "x-content-type": contentType,
      ...(durationMs !== null && { "x-attachment-duration-ms": durationMs }),
    } }),
  readAttachment: async (origin, id) => {
    const reply = await invoke<ArrayBuffer | { status: number; body: unknown }>("read_attachment", { origin, id });
    return reply instanceof ArrayBuffer ? { status: 200, body: reply } : reply;
  },
  files: {
    list: (spaceId, taskId) => invoke("list_local_attachments", { spaceId, taskId }),
    save: async (spaceId, attachment, file) => invoke("save_local_attachment", new Uint8Array(await file.arrayBuffer()), { headers: {
      "x-space-id": encodeURIComponent(spaceId), "x-attachment": encodeURIComponent(JSON.stringify(attachment)),
    } }),
    read: (spaceId, id) => invoke("read_local_attachment", { spaceId, id }),
    setThumbnail: (spaceId, id, thumbnail) => invoke("set_local_thumbnail", { spaceId, id, thumbnail }),
    remove: (spaceId, id) => invoke("delete_local_attachment", { spaceId, id }),
  },
  saveBackup: (backup) => invoke("save_local_backup", { backup }),
  drafts: (request) => invoke("task_drafts", { request }),
  copies: {
    run: (action, input) => invoke("attachment_copies", { request: { action, ...input } }),
    // A miniatura não cabe com folga em um cabeçalho. O armazenamento mantém a que já conhece.
    save: async (spaceId, { thumbnail: _thumbnail, ...attachment }, file, pending) => invoke("save_attachment_copy", new Uint8Array(await file.arrayBuffer()), { headers: {
      "x-space-id": encodeURIComponent(spaceId), "x-attachment": encodeURIComponent(JSON.stringify(attachment)),
      ...(pending && { "x-pending": "1" }),
    } }),
    read: (spaceId, id) => invoke("read_attachment_copy", { spaceId, id }),
  },
};

/** Só em desenvolvimento e fora do Tauri: guarda o espaço local e os anexos na memória para conferir a interface no navegador. */
function previewBridge(): Bridge {
  const previewCode = "7K3M9QXT2WHB5RNZ8CDV4YEP6JFA";
  let hasRecoveryKey = false;
  const mem = memoryDesktopBridge(
    async () => { throw new Error("A prévia no navegador não conecta a servidores."); },
    {
      recoveryKey: {
        exists: async () => hasRecoveryKey,
        create: async () => { hasRecoveryKey = true; return previewCode; },
        open: async (code) => { if (code !== previewCode) throw { code: "wrong-code" }; },
      },
      copies: memoryCopies(),
    },
  );
  mem.bridge.files = mem.files();
  return mem.bridge;
}

const bridge = import.meta.env.DEV && !isTauri() ? previewBridge() : nativeBridge;

export const desktop = createDesktop(bridge, () => { void invalidate(); }, clearCache, () => knownLocale() ?? DEFAULT_LOCALE);

/** Grava em Downloads. A WebView não baixa arquivos por link em todos os sistemas. */
export const saveDownload = isTauri() ? async (name: string, file: Blob) =>
  await invoke<string>("save_download", new Uint8Array(await file.arrayBuffer()), { headers: { "x-file-name": encodeURIComponent(name) } })
  : undefined;

/**
 * Arrasta o arquivo para outro app pelo sistema. No macOS, a WebView entregaria só a URL da imagem.
 * O Windows e o Linux ficam com o arrasto da WebView, que já leva o arquivo.
 */
export const dragFile = isTauri() && navigator.userAgent.includes("Macintosh")
  ? async (name: string, file: Blob, preview: Uint8Array) => {
    const body = new Uint8Array(preview.length + file.size);
    body.set(preview);
    body.set(new Uint8Array(await file.arrayBuffer()), preview.length);
    await invoke<void>("drag_attachment", body, {
      headers: { "x-file-name": encodeURIComponent(name), "x-preview-length": String(preview.length) },
    });
  }
  : undefined;

/** Grava em Downloads o backup do espaço local, com os anexos. */
export async function saveLocalBackup() {
  try {
    return await desktop.saveBackup();
  } catch (error) {
    throw new ApiFailure(0, "DOWNLOAD_FAILED", typeof error === "string" ? error : "Não foi possível salvar o arquivo em Downloads.");
  }
}

/** Os anexos de uma conta ficam no servidor, e o backup dela é só o JSON. */
export const saveOpenBackup = async () => desktop.getStatus().active === "local" ? saveLocalBackup() : undefined;

export const openPublicProject = (origin: string, token: string) =>
  invoke<void>("open_public_project", { origin, token });

/** A senha é trocada no site do servidor, no navegador do sistema. */
export const openPasswordPage = (origin: string) => invoke<void>("open_password_page", { origin });
/** Novidades das versões ou guia de operação, no navegador do sistema. */
export const openFeitoPage = (page: "releases" | "guide") => invoke<void>("open_feito_page", { page });

export const openSupportPage = isTauri() ? () => invoke<void>("open_support_page") : undefined;

export const appUpdate = createAppUpdate(isTauri() ? {
  check: () => invoke<AvailableUpdate | null>("check_app_update"),
  download: (version, onProgress) => {
    const channel = new Channel<{ received: number; total: number | null }>();
    channel.onmessage = ({ received, total }) => onProgress(received, total);
    return invoke<void>("download_app_update", { version, onProgress: channel });
  },
  cancel: () => invoke<void>("cancel_app_update"),
  install: (version) => invoke<void>("install_app_update", { version }),
} : undefined);

let eventCommands = Promise.resolve();

export function watchServer(origin: string) {
  let active = true;
  let connected = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 1_000;
  let subscription: number | undefined;

  function reconnect() {
    if (!active) return;
    connected = false;
    retry = setTimeout(connect, delay);
    delay = Math.min(delay * 2, 60_000);
  }

  function connect() {
    const channel = new Channel<number | null>();
    channel.onmessage = (revision) => {
      if (!active) return;
      if (revision === null) return reconnect();
      connected = true;
      delay = 1_000;
      void desktop.syncForRevision(origin, revision);
    };
    eventCommands = eventCommands.then(async () => {
      if (!active) return;
      try {
        subscription = await invoke<number>("start_product_events", { origin, channel });
      } catch {
        reconnect();
      }
    });
  }

  connect();
  return {
    connected: () => connected,
    close() {
      active = false;
      clearTimeout(retry);
      eventCommands = eventCommands.then(async () => {
        if (subscription !== undefined) {
          await invoke("stop_product_events", { subscription }).catch(() => undefined);
        }
      });
    },
  };
}
