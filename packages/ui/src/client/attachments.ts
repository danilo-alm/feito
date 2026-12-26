"use client";
// Anexos das tarefas. Os envios e os arquivos abertos ficam só na memória e pertencem ao espaço aberto.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { TaskAttachment, TaskAttachments } from "@feito/core/types";
import { ApiFailure, api, dragFile } from "./api";
import { intlLocale } from "./locale";
import { beginProjection, cacheScope, getQueryData, onCacheClear, setQueryData, updateQueryData, useQuery, type QueryData } from "./store";
import { patchTaskFields } from "./task-projections";
import { createThumbnail } from "./thumbnail";

/** Bytes com nome: o `File` do navegador ou um arquivo do aparelho no app do celular. */
export type AttachmentFile = Blob & { readonly name: string };

/** Arquivo escolhido ou gravado que ainda não foi enviado. O `id` será o do anexo. */
export type PendingFile = { id: string; file: AttachmentFile; durationMs: number | null };
export type Upload = PendingFile & {
  taskId: string;
  /** `rejected` não adianta repetir: o arquivo ou a tarefa passa do limite. */
  status: "waiting" | "sending" | "failed" | "rejected";
  /** Fração enviada. Ausente quando o transporte não a informa. */
  progress?: number;
  error?: unknown;
};

const defaultLimits = { maxBytes: 50 * 1024 * 1024, maxPerTask: 50 };
let limits = defaultLimits;
export const attachmentLimits = () => limits;

export const attachmentsKey = (taskId: string) => `attachments:${taskId}`;

export async function loadAttachments(taskId: string): Promise<TaskAttachments> {
  const scope = cacheScope();
  try {
    const page = await api.attachments.list(taskId);
    if (scope === cacheScope()) limits = { maxBytes: page.maxBytes, maxPerTask: page.maxPerTask };
    return page;
  } catch (error) {
    // A tarefa recém-criada pode ainda não ter chegado ao servidor.
    if (error instanceof ApiFailure && error.code === "NOT_FOUND") return { attachments: [], ...limits };
    throw error;
  }
}

/** The count that lists and the task detail show. */
const shiftCount = (taskId: string, delta: number) => (data: QueryData) =>
  patchTaskFields(data, taskId, ({ attachmentCount }) => ({ attachmentCount: Math.max(0, attachmentCount + delta) }));

export const useAttachments = (taskId: string | null) =>
  useQuery<TaskAttachments>(taskId && attachmentsKey(taskId), () => loadAttachments(taskId!));

// ---------- Envios ----------

const noUploads: readonly Upload[] = [];
const uploads = new Map<string, readonly Upload[]>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const watched = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();
let failureListener: ((upload: Upload) => void) | undefined;

function setUploads(taskId: string, update: (current: readonly Upload[]) => readonly Upload[]) {
  const next = update(uploads.get(taskId) ?? noUploads);
  if (next.length) uploads.set(taskId, next);
  else uploads.delete(taskId);
  for (const listener of listeners) listener();
}

const patchUpload = (taskId: string, id: string, patch: Partial<Upload>) =>
  setUploads(taskId, (current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
const findUpload = (taskId: string, id: string) => uploads.get(taskId)?.find((item) => item.id === id);
const dropUpload = (taskId: string, id: string) =>
  setUploads(taskId, (current) => current.filter((item) => item.id !== id));

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Envios da tarefa na tela. Enquanto ela está aberta, as falhas aparecem na lista, sem aviso separado. */
export function useUploads(taskId: string) {
  useEffect(() => {
    watched.set(taskId, (watched.get(taskId) ?? 0) + 1);
    return () => { watched.set(taskId, watched.get(taskId)! - 1); };
  }, [taskId]);
  return useSyncExternalStore(subscribe, () => uploads.get(taskId) ?? noUploads, () => noUploads);
}

export const hasActiveUploads = () => [...uploads.values()].flat().some(({ status }) => status === "waiting" || status === "sending");

/** Avisa sobre a falha de um envio cuja tarefa não está aberta. */
export function onUploadFailure(listener: (upload: Upload) => void) {
  failureListener = listener;
  return () => { if (failureListener === listener) failureListener = undefined; };
}

/** Nome aceito pelo servidor: sem separadores nem controles, com até 255 caracteres e a extensão preservada. */
export function attachmentFileName(input: string) {
  const name = input.toWellFormed().replace(/[/\\]/g, "-").replace(/\p{Cc}/gu, "").trim() || "arquivo";
  if (name.length <= 255) return name;
  const extension = /\.[^.]{1,16}$/.exec(name)?.[0] ?? "";
  return (name.slice(0, 255 - extension.length) + extension).toWellFormed();
}

/** Duração de um áudio escolhido do disco, quando o navegador consegue ler. */
function audioDuration(file: AttachmentFile) {
  if (!file.type.startsWith("audio/") || typeof Audio === "undefined") return Promise.resolve(null);
  return new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (value: number | null) => {
      clearTimeout(timer);
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 3_000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : null);
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

/** Guarda a miniatura de uma foto que ainda não tem. Sem ela, o anexo continua válido e a próxima abertura tenta de novo. */
async function withThumbnail(attachment: TaskAttachment, image: Blob) {
  if (attachment.kind !== "image" || attachment.thumbnail) return attachment;
  const scope = cacheScope();
  const thumbnail = await createThumbnail(image);
  if (!thumbnail || scope !== cacheScope()) return attachment;
  return api.attachments.setThumbnail(attachment.id, thumbnail).catch(() => attachment);
}

/** Cria a miniatura que falta a partir da foto que acabou de ser aberta. */
export async function addMissingThumbnail(photo: TaskAttachment, image: Blob) {
  const scope = cacheScope();
  const saved = await withThumbnail(photo, image);
  if (saved === photo || scope !== cacheScope()) return;
  setQueryData<TaskAttachments>(attachmentsKey(photo.taskId), (page) => page && {
    ...page, attachments: page.attachments.map((item) => item.id === photo.id ? { ...item, ...saved } : item),
  });
}

async function send(taskId: string, id: string) {
  const upload = findUpload(taskId, id);
  if (upload?.status !== "waiting") return;
  const controller = new AbortController();
  const scope = cacheScope();
  controllers.set(id, controller);
  patchUpload(taskId, id, { status: "sending" });
  try {
    const durationMs = upload.durationMs ?? await audioDuration(upload.file);
    if (controller.signal.aborted) return;
    const uploading = api.attachments.upload(
      taskId, { id, name: attachmentFileName(upload.file.name), file: upload.file, durationMs },
      { signal: controller.signal, onProgress: (progress) => patchUpload(taskId, id, { progress }) },
    ).then((attachment) => withThumbnail(attachment, upload.file));
    const cancelled = new Promise<undefined>((resolve) => {
      controller.signal.addEventListener("abort", () => resolve(undefined), { once: true });
    });
    // O desktop não interrompe um envio em andamento: o próximo da fila não espera por ele.
    const attachment = await Promise.race([uploading, cancelled]);
    if (!attachment) {
      // O que chegar ao servidor depois de cancelado é excluído, se a conta ainda for a mesma.
      uploading.then(() => scope === cacheScope() ? api.attachments.remove(id) : undefined).catch(() => {});
      return;
    }
    // Cancelado ou em outro espaço: a resposta não pertence mais à tela.
    if (controller.signal.aborted) return;
    const repeated = getQueryData<TaskAttachments>(attachmentsKey(taskId))?.attachments.some((item) => item.id === id);
    setQueryData<TaskAttachments>(attachmentsKey(taskId), (page) => page && {
      ...page, attachments: [...page.attachments.filter((item) => item.id !== id), attachment],
    });
    if (!repeated) updateQueryData(shiftCount(taskId, 1));
    dropUpload(taskId, id);
  } catch (error) {
    if (controller.signal.aborted) return;
    const rejected = error instanceof ApiFailure && ["ATTACHMENT_TOO_LARGE", "ATTACHMENT_LIMIT", "ATTACHMENTS_DISABLED", "ATTACHMENT_STORAGE_FULL", "VALIDATION_FAILED"].includes(error.code);
    const failed: Upload = { ...upload, status: rejected ? "rejected" : "failed", progress: undefined, error };
    patchUpload(taskId, id, failed);
    if (!watched.get(taskId)) failureListener?.(failed);
  } finally {
    if (controllers.get(id) === controller) controllers.delete(id);
  }
}

function enqueue(taskId: string, id: string) {
  queue = queue.then(() => send(taskId, id));
}

/** Envia um arquivo por vez, na ordem escolhida. */
export function attachFiles(taskId: string, files: readonly PendingFile[]) {
  let room = limits.maxPerTask - (getQueryData<TaskAttachments>(attachmentsKey(taskId))?.attachments.length ?? 0)
    - (uploads.get(taskId)?.filter(({ status }) => status !== "rejected").length ?? 0);
  const added = files.map((pending): Upload => {
    if (pending.file.size > limits.maxBytes) {
      return { ...pending, taskId, status: "rejected", error: new ApiFailure(413, "ATTACHMENT_TOO_LARGE", "O arquivo excede o tamanho permitido.") };
    }
    if (room-- <= 0) {
      return { ...pending, taskId, status: "rejected", error: new ApiFailure(422, "ATTACHMENT_LIMIT", "Esta tarefa atingiu o limite de anexos.") };
    }
    return { ...pending, taskId, status: "waiting" };
  });
  setUploads(taskId, (current) => [...current, ...added]);
  for (const upload of added) {
    if (upload.status === "waiting") enqueue(taskId, upload.id);
    else if (!watched.get(taskId)) failureListener?.(upload);
  }
}

export function retryUpload({ taskId, id }: Upload) {
  if (findUpload(taskId, id)?.status !== "failed") return;
  patchUpload(taskId, id, { status: "waiting", error: undefined });
  enqueue(taskId, id);
}

/** Cancela o envio em andamento ou tira da lista o que falhou. */
export function discardUpload({ taskId, id }: Upload) {
  controllers.get(id)?.abort();
  dropUpload(taskId, id);
}

/** Tira o anexo da lista na hora. Só esta exclusão é desfeita se falhar. */
export async function removeAttachment({ id, taskId }: TaskAttachment) {
  const key = attachmentsKey(taskId);
  const without = (page: TaskAttachments) => ({ ...page, attachments: page.attachments.filter((item) => item.id !== id) });
  const layer = beginProjection((data) => {
    const page = data.get(key) as TaskAttachments | undefined;
    if (page) data.set(key, without(page));
    shiftCount(taskId, -1)(data);
  });
  try {
    await api.attachments.remove(id).catch((error: unknown) => {
      if (!(error instanceof ApiFailure && error.code === "NOT_FOUND")) throw error;
    });
    setQueryData<TaskAttachments>(key, (page) => page && without(page));
    updateQueryData(shiftCount(taskId, -1));
  } finally {
    layer.finish();
  }
}

// ---------- Conteúdo aberto ----------

type Content = { blob: Blob; url: string };
type OpenContent = { refs: number; loaded?: Content; promise: Promise<Content>; release?: ReturnType<typeof setTimeout> };
const contents = new Map<string, OpenContent>();
const KEEP_MS = 30_000;

function openContent(attachment: TaskAttachment) {
  let entry = contents.get(attachment.id);
  if (!entry) {
    const created: OpenContent = {
      refs: 0,
      promise: api.attachments.content(attachment).then((blob) => {
        if (contents.get(attachment.id) !== created) throw new ApiFailure(409, "WORKSPACE_CHANGED", "O espaço de trabalho mudou.");
        created.loaded = { blob, url: URL.createObjectURL(blob) };
        return created.loaded;
      }),
    };
    created.promise.catch(() => { if (contents.get(attachment.id) === created) contents.delete(attachment.id); });
    contents.set(attachment.id, created);
    entry = created;
  }
  return entry;
}

function dropContent(id: string, entry: OpenContent) {
  if (contents.get(id) === entry) contents.delete(id);
  if (entry.loaded) URL.revokeObjectURL(entry.loaded.url);
}

/**
 * Bytes do anexo e uma URL para exibi-los. Quem mostra o mesmo anexo divide a leitura, que é descartada
 * pouco depois de sair da tela. Sem `enabled`, devolve só o que outra parte da tela já abriu.
 */
export function useAttachmentContent(attachment: TaskAttachment, enabled = true) {
  const [state, setState] = useState<{ id: string; content?: Content; error?: unknown }>({ id: attachment.id });
  const [attempt, setAttempt] = useState(0);
  const { id } = attachment;
  useEffect(() => {
    if (!enabled && !contents.has(id)) return;
    let active = true;
    const entry = openContent(attachment);
    clearTimeout(entry.release);
    entry.refs += 1;
    entry.promise.then(
      (content) => { if (active) setState({ id, content }); },
      (error: unknown) => { if (active) setState({ id, error }); },
    );
    return () => {
      active = false;
      entry.refs -= 1;
      if (!entry.refs) entry.release = setTimeout(() => dropContent(id, entry), KEEP_MS);
    };
    // O conteúdo de um anexo não muda: o id basta.
  }, [id, enabled, attempt]);
  const current = state.id === id ? state : undefined;
  return {
    content: current?.content, error: current?.error,
    retry: () => { setState({ id }); setAttempt((value) => value + 1); },
  };
}

/** Lê o anexo e o mantém por um tempo, como quem o mostra. */
async function holdContent<T>(attachment: TaskAttachment, use: (content: Content) => T | Promise<T>) {
  const entry = openContent(attachment);
  clearTimeout(entry.release);
  entry.refs += 1;
  try {
    return await use(await entry.promise);
  } finally {
    entry.refs -= 1;
    if (!entry.refs) entry.release = setTimeout(() => dropContent(attachment.id, entry), KEEP_MS);
  }
}

/** Começa a ler o anexo ao pressionar, para o arquivo estar pronto quando o arrasto começar. */
export const preloadAttachment = (attachment: TaskAttachment) => void holdContent(attachment, () => undefined).catch(() => undefined);

const base64Bytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Arrasta o arquivo original para outro app, com a miniatura junto ao cursor. Termina quando ele é solto. */
export const dragAttachment = (attachment: TaskAttachment) => holdContent(attachment, ({ blob }) =>
  dragFile(attachment.name, blob, attachment.thumbnail ? base64Bytes(attachment.thumbnail) : new Uint8Array()));

/** PNG da imagem, o único formato de imagem que a área de transferência aceita em todos os navegadores. */
async function pngImage(image: Blob) {
  if (image.type === "image/png") return image;
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => png ? resolve(png) : reject(new Error("PNG")), "image/png"));
  } finally {
    bitmap.close();
  }
}

/**
 * Copia a foto para a área de transferência do sistema. O PNG entra como promessa para o Safari e o
 * WKWebView aceitarem a escrita ainda dentro do clique.
 */
export const copyImage = (image: Blob) =>
  navigator.clipboard.write([new ClipboardItem({ "image/png": pngImage(image) })]);

onCacheClear(() => {
  for (const controller of controllers.values()) controller.abort();
  controllers.clear();
  uploads.clear();
  limits = defaultLimits;
  for (const [id, entry] of contents) {
    clearTimeout(entry.release);
    dropContent(id, entry);
  }
  for (const listener of listeners) listener();
});

// ---------- Textos ----------

export function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: unit < 2 || value >= 100 ? 0 : 1 }).format(value)} ${units[unit]}`;
}

export function formatDuration(milliseconds: number) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const tail = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}` : `${minutes}:${tail}`;
}
