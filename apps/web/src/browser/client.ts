"use client";
import { useSyncExternalStore } from "react";
import { clearDownloadUrls, configureApi, type ApiInit } from "@feito/ui/client/api";
import { registerTagOrder } from "@feito/ui/client/colors";
import { clearComposer } from "@feito/ui/client/composer";
import { clearParkedEditors, closeEditor } from "@feito/ui/client/editor-store";
import { clearScrollPositions } from "@feito/ui/client/scroll-memory";
import { forgetRoute } from "@feito/ui/client/last-route";
import { DEFAULT_LOCALE, knownLocale } from "@feito/ui/client/locale";
import { clearCache, invalidate } from "@feito/ui/client/store";
import { clearTaskMutationQueues } from "@feito/ui/client/task-mutations";
import type { StoredDraft } from "@feito/core/types";
import { configureDrafts } from "@feito/ui/client/task-drafts";
import { clearInlineCreateQueues } from "@feito/ui/components/task-editor";
import { createBrowserSqliteStorage } from "./sqlite/client";
import { createProfileWorkspace, initialStatus, type SyncReport } from "@feito/ui/client/workspace";

const channelName = "feito:browser:changed";
let channel: BroadcastChannel | undefined;

function signalSync(report: SyncReport) {
  channel?.postMessage(report);
}

function signalChange() {
  channel?.postMessage(null);
  if (!channel) {
    try { localStorage.setItem(channelName, crypto.randomUUID()); } catch { /* Foco e visibilidade também revalidam. */ }
  }
}

function clearMemory() {
  clearCache();
  clearDownloadUrls();
  clearComposer();
  closeEditor();
  clearParkedEditors();
  clearScrollPositions();
  clearTaskMutationQueues();
  clearInlineCreateQueues();
  registerTagOrder([], []);
}

/** Só XMLHttpRequest informa o andamento de um envio. */
function network(url: string, init: ApiInit): Promise<Response> {
  const { onProgress, ...request } = init;
  if (!onProgress) return fetch(url, request);
  return new Promise((resolve, reject) => {
    const { signal } = request;
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const fail = () => {
      signal?.removeEventListener("abort", abort);
      reject(new TypeError("Network request failed"));
    };
    if (signal?.aborted) return fail();
    signal?.addEventListener("abort", abort, { once: true });
    xhr.open(request.method ?? "GET", url);
    new Headers(request.headers).forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.upload.onprogress = (event) => { if (event.lengthComputable && event.total) onProgress(event.loaded / event.total); };
    xhr.onerror = fail;
    xhr.onabort = fail;
    xhr.onload = () => {
      signal?.removeEventListener("abort", abort);
      resolve(new Response(xhr.responseText, {
        status: xhr.status, headers: { "Content-Type": xhr.getResponseHeader("Content-Type") ?? "application/json" },
      }));
    };
    xhr.send(request.body as XMLHttpRequestBodyInit | null | undefined);
  });
}

const storage = createBrowserSqliteStorage(process.env.FEITO_SQLITE_WORKER!);

export const workspace = createProfileWorkspace({
  network,
  storage,
  exclusive: async (name, run) => await (navigator.locks ? navigator.locks.request("feito:browser:" + name, run) : run()),
  changed: signalChange,
  report: signalSync,
  onData: () => { void invalidate(undefined, { retainInactive: true }); },
  onSwitch: clearMemory,
  onForget: (userId) => forgetRoute(`account:${userId}`),
});

export function useWorkspaceStatus() {
  return useSyncExternalStore(workspace.subscribe, workspace.getStatus, () => initialStatus);
}

export function persistBrowserData() {
  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch { /* A permissão opcional não impede abrir o espaço. */ }
}

/** Abre o espaço sem conta deste navegador. O idioma do navegador só abre o espaço: o primeiro acesso pergunta o idioma logo em seguida. */
export async function openLocalSpace() {
  persistBrowserData();
  await workspace.openLocal(knownLocale() ?? DEFAULT_LOCALE);
}

/** Rascunhos de tarefas no mesmo SQLite, presos à seleção aberta: sair da conta apaga os dela junto com o espaço. */
function draftStore() {
  const draft = storage.draft!;
  // Mesmos identificadores de espaço do armazenamento (sqlite/profile-storage.ts).
  const open = () => {
    const { epoch, space } = workspace.getStatus();
    const spaceId = space.kind === "account" ? "account:" + space.user.id : space.kind === "local" ? "local" : null;
    return spaceId ? { spaceId, epoch } : null;
  };
  return {
    read: async (context: string) => {
      const selection = open();
      return selection ? await draft({ kind: "read", ...selection, context }) : null;
    },
    write: async (context: string, value: StoredDraft) => {
      const selection = open();
      if (selection) await draft({ kind: "write", ...selection, context, draft: value });
    },
    remove: async (context: string) => {
      const selection = open();
      if (selection) await draft({ kind: "remove", ...selection, context });
    },
  };
}

export function startBrowserWorkspace() {
  configureApi({ fetch: workspace.fetch, onAuthFailure: undefined });
  configureDrafts(draftStore());

  let stream: EventSource | undefined;
  let epoch: string | undefined;
  let disconnected = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 1_000;

  function observe() {
    const status = workspace.getStatus();
    const next = status.space.kind === "account" && status.loaded && status.sync !== "login" && navigator.onLine
      ? status.epoch : undefined;
    if (next === epoch && !disconnected) return;
    if (next === epoch && retry !== undefined) return;
    stream?.close();
    epoch = next;
    disconnected = false;
    if (retry !== undefined) clearTimeout(retry);
    retry = undefined;
    if (!epoch) return;

    const events = new EventSource("/api/v1/product-events");
    stream = events;
    events.addEventListener("revision", (event: MessageEvent<string>) => {
      if (events !== stream || events.readyState === EventSource.CLOSED) return;
      delay = 1_000;
      const revision = Number(event.data);
      if (Number.isSafeInteger(revision) && revision >= 0) void workspace.sync({ revision });
    });
    events.onerror = () => {
      if (events !== stream || events.readyState !== EventSource.CLOSED) return;
      disconnected = true;
      retry = setTimeout(() => {
        retry = undefined;
        void workspace.sync();
        observe();
      }, delay);
      delay = Math.min(delay * 2, 60_000);
    };
  }

  function reconnect() {
    observe();
    void workspace.reconnect();
  }
  function refresh() {
    void workspace.refresh().then(() => {
      const { sync, pending } = workspace.getStatus();
      if (pending && sync !== "login" && sync !== "error") void workspace.sync();
    });
  }
  function visible() {
    if (document.visibilityState === "visible") reconnect();
  }
  function storageEvent(event: StorageEvent) {
    if (event.key === channelName) refresh();
  }

  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(channelName);
      channel.onmessage = ({ data }: MessageEvent<SyncReport | null>) => {
        if (data) workspace.adopt(data);
        else refresh();
      };
    }
  } catch { /* Use o evento de armazenamento se o canal estiver indisponível. */ }
  const unsubscribe = workspace.subscribe(observe);
  window.addEventListener("storage", storageEvent);
  window.addEventListener("online", reconnect);
  window.addEventListener("offline", reconnect);
  window.addEventListener("focus", reconnect);
  window.addEventListener("pageshow", reconnect);
  document.addEventListener("visibilitychange", visible);
  const timer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    const { space, sync } = workspace.getStatus();
    if (space.kind !== "account") {
      void workspace.reconnect();
      return;
    }
    if (sync !== "login" && sync !== "error" && (!stream || stream.readyState !== EventSource.OPEN)) {
      void workspace.sync();
    }
  }, 30_000);
  reconnect();

  return () => {
    unsubscribe();
    stream?.close();
    if (retry !== undefined) clearTimeout(retry);
    clearInterval(timer);
    channel?.close();
    channel = undefined;
    window.removeEventListener("storage", storageEvent);
    window.removeEventListener("online", reconnect);
    window.removeEventListener("offline", reconnect);
    window.removeEventListener("focus", reconnect);
    window.removeEventListener("pageshow", reconnect);
    document.removeEventListener("visibilitychange", visible);
    configureDrafts(null);
  };
}
