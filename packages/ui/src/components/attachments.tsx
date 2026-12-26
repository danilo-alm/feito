"use client";

import { useReadReveal } from "./motion";
import { ListSkeleton, Skeleton, SkeletonBlock } from "./skeleton";
import {
  useEffect, useRef, useState, type DragEvent, type ReactNode,
} from "react";
import type { TaskAttachment, TaskDetail } from "@feito/core/types";
import { api, ApiFailure, canDragFiles, errorMessage, hasLocalAttachments } from "../client/api";
import {
  addMissingThumbnail, attachFiles, attachmentLimits, copyImage, discardUpload, dragAttachment, formatBytes, formatDuration, hasActiveUploads, onUploadFailure, preloadAttachment, removeAttachment,
  retryUpload, useAttachmentContent, useAttachments, useUploads, type PendingFile, type Upload,
} from "../client/attachments";
import { useAccountSession, useApp } from "./app";
import { AudioPlayer } from "./audio-player";
import { AudioRecorderDialog } from "./audio-recorder";
import {
  IconActualSize, IconCamera, IconChevronLeft, IconChevronRight, IconClipboardCopy, IconDownload, IconFile, IconFileUp, IconFitScreen, IconImage, IconMic, IconMore,
  IconTrash, IconUpload, IconX, IconZoomIn, IconZoomOut,
} from "./icons";
import { usePhotoZoom } from "./photo-zoom";
import { translateMessage } from "../client/locale";
import { useT } from "./language";
import { Dialog, MenuButton, useIsMobile, useToast, type MenuItem } from "./ui";
import { MENU_KEYS } from "../client/menu-keys";

const PHOTOS_SHOWN = 6;
// Áudios pequenos abrem com a tarefa para mostrar a forma de onda.
const EAGER_AUDIO_BYTES = 2 * 1024 * 1024;

const pendingFiles = (files: Iterable<File>): PendingFile[] =>
  [...files].map((file) => ({ id: crypto.randomUUID(), file, durationMs: null }));

/** Contas têm anexos. O espaço sem conta, que não tem e-mail, só quando o app guarda arquivos. */
export const useAttachmentsEnabled = () => !!useApp().me.user.email || hasLocalAttachments();
/** A administração pode desligar os envios de uma conta. Os anexos que já existem continuam abrindo. */
export function useAttachingAllowed() {
  const allowed = useAccountSession().data?.limits?.attachments !== false;
  return useAttachmentsEnabled() && allowed;
}

/** A sessão já traz o limite da conta, mesmo antes de abrir uma tarefa com anexos. */
function useAttachmentMaxBytes() {
  const { account, me } = useApp();
  const session = useAccountSession().data;
  if (account.sync && !session?.limits) return undefined;
  return (session ?? me).limits?.fileBytes ?? attachmentLimits().maxBytes;
}

/** Avisa quando um envio falha com a tarefa fechada e antes de sair com envios em andamento. */
export function UploadNotices() {
  const t = useT();
  const app = useApp();
  const toast = useToast();
  useEffect(() => onUploadFailure((upload) => {
    if (upload.error instanceof ApiFailure && ["UNAUTHENTICATED", "WORKSPACE_CHANGED"].includes(upload.error.code)) return;
    toast(t("Não foi possível enviar “{0}”.", [upload.file.name]), {
      bad: true, action: { label: t("Abrir tarefa"), onClick: () => app.openTask(upload.taskId) },
    });
  }), [app, t, toast]);
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => { if (hasActiveUploads()) event.preventDefault(); };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);
  return null;
}

/** Botão "Anexar": escolhe arquivos, fotos ou grava um áudio. */
export function AttachButton({ onFiles, className, label, children }: {
  onFiles: (files: PendingFile[]) => void; className: string; label: string; children: ReactNode;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const [recording, setRecording] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const maxBytes = useAttachmentMaxBytes();
  const record: MenuItem = { label: t("Gravar áudio"), icon: <IconMic />, onSelect: () => setRecording(true) };
  const input = (ref: typeof file, options: { accept?: string; capture?: "environment" }) => (
    <input ref={ref} type="file" hidden multiple={!options.capture} {...options}
      onChange={(event) => {
        const files = pendingFiles(event.target.files ?? []);
        // Permite escolher o mesmo arquivo de novo.
        event.target.value = "";
        if (files.length) onFiles(files);
      }} />
  );
  return (
    <>
      <MenuButton className={className} label={label} title={t("Anexar")} note={maxBytes === undefined ? undefined : t("Até {0} por arquivo.", [formatBytes(maxBytes)])}
        items={() => mobile ? [
          { label: t("Tirar foto"), icon: <IconCamera />, onSelect: () => camera.current?.click() },
          { label: t("Escolher da galeria"), icon: <IconImage />, onSelect: () => photo.current?.click() },
          record,
          { label: t("Arquivo"), icon: <IconFile />, onSelect: () => file.current?.click() },
        ] : [
          { label: t("Arquivo do computador"), icon: <IconFileUp />, onSelect: () => file.current?.click() },
          { label: t("Foto"), icon: <IconImage />, onSelect: () => photo.current?.click() },
          record,
        ]}>{children}</MenuButton>
      {input(file, {})}
      {input(photo, { accept: "image/*" })}
      {input(camera, { accept: "image/*", capture: "environment" })}
      <AudioRecorderDialog open={recording} maxBytes={maxBytes ?? attachmentLimits().maxBytes} onClose={() => setRecording(false)}
        onRecorded={(recorded) => onFiles([recorded])} onPickFile={() => file.current?.click()} />
    </>
  );
}

/** Arrastar uma foto do próprio app também leva "Files", mas ela já está anexada. */
let draggingFromApp = false;
if (typeof window !== "undefined") {
  window.addEventListener("dragstart", () => { draggingFromApp = true; }, true);
  window.addEventListener("dragend", () => { draggingFromApp = false; }, true);
}

/**
 * Leva o arquivo original para outro app quando o app nativo arrasta pelo sistema. O arrasto da página
 * entregaria só a URL da imagem, que chats colam como texto.
 */
function attachmentDrag(attachment: TaskAttachment, enabled = true) {
  if (!enabled || !canDragFiles()) return {};
  return {
    draggable: true,
    onPointerDown: (event: React.PointerEvent) => { if (event.button === 0) preloadAttachment(attachment); },
    onDragStart: (event: DragEvent) => {
      event.preventDefault();
      // Sem o arrasto da página não há dragend: a área de soltar volta a aceitar quando o do sistema termina.
      draggingFromApp = true;
      void dragAttachment(attachment).catch(() => undefined).finally(() => { draggingFromApp = false; });
    },
  };
}

/** Uma imagem por item, com o nome que o Chromium dá a capturas coladas. */
async function clipboardImages(): Promise<File[]> {
  try {
    const items = await navigator.clipboard.read();
    return await Promise.all(items.flatMap((item) => item.types.filter((type) => type.startsWith("image/")).slice(0, 1)
      .map(async (type) => new File([await item.getType(type)], `image.${type.slice(6).split(/[+;]/)[0]}`, { type }))));
  } catch {
    return [];
  }
}

/** Soltar e colar arquivos na área. Diálogos abertos por cima dela e arrastes que começam no app não contam. */
export function useFileDrop(enabled: boolean, onFiles: (files: PendingFile[]) => void) {
  const [dragging, setDragging] = useState(0);
  const inside = (event: { currentTarget: Element; target: EventTarget }) => event.currentTarget.contains(event.target as Node);
  const accepts = (event: DragEvent) => enabled && !draggingFromApp && inside(event) && event.dataTransfer.types.includes("Files");
  return {
    dragging: enabled && dragging > 0,
    onPaste: (event: ClipboardEvent) => {
      const clipboard = event.clipboardData;
      if (!enabled || event.defaultPrevented || !clipboard) return;
      // O WebKitGTK (Linux) entrega o evento sem nenhum tipo, mesmo para texto, que segue colando normalmente.
      // A imagem só aparece na API assíncrona.
      if (!clipboard.types.length) {
        void clipboardImages().then((images) => { if (images.length) onFiles(pendingFiles(images)); });
        return;
      }
      const files = [...clipboard.files];
      // Uma imagem pode vir junto de uma representação em texto ou HTML.
      const pasted = clipboard.types.includes("text/plain") ? files.filter((file) => file.type.startsWith("image/")) : files;
      if (!pasted.length) return;
      event.preventDefault();
      onFiles(pendingFiles(pasted));
    },
    dropProps: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(Math.max(1, event.dataTransfer.items.length));
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(0);
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        setDragging(0);
        if (!accepts(event)) return;
        event.preventDefault();
        // Pastas chegam como arquivos vazios e sem tipo.
        const items = [...event.dataTransfer.items];
        const files = [...event.dataTransfer.files].filter((_, index) => !items[index]?.webkitGetAsEntry?.()?.isDirectory);
        if (files.length) onFiles(pendingFiles(files));
      },
    },
  };
}

export function DropOverlay({ target }: { target: string }) {
  const t = useT();
  return (
    <div className="at-drop" aria-hidden="true">
      <div><IconUpload /><strong>{t("Solte para anexar")}</strong><span>{target}</span></div>
    </div>
  );
}

// ---------- Detalhe da tarefa ----------

export function TaskAttachments({ task, variant }: { task: TaskDetail; variant: "desktop" | "mobile" }) {
  const t = useT();
  const query = useAttachments(task.id);
  const uploads = useUploads(task.id);
  const [viewing, setViewing] = useState<string | null>(null);
  const [allPhotos, setAllPhotos] = useState(false);
  const section = useRef<HTMLElement>(null);
  const newest = uploads.at(-1)?.id;
  // No celular, a lista costuma estar abaixo da parte visível quando o arquivo é escolhido.
  useEffect(() => { if (newest && variant === "mobile") section.current?.scrollIntoView({ block: "end" }); }, [newest, variant]);
  const page = query.data;

  const attachments = page?.attachments ?? [];
  const photos = attachments.filter(({ kind }) => kind === "image");
  const shown = allPhotos ? photos : photos.slice(0, PHOTOS_SHOWN);
  // Antes da lista chegar, a contagem da tarefa diz se há o que esperar.
  const total = page ? attachments.length : task.attachmentCount;
  const failed = !page && !!query.error;
  useReadReveal(page ? true : failed ? undefined : false, {
    ref: section, key: task.id, selector: ":scope > :is(.at-photos, .at-row:not([data-upload]))",
  });
  // O botão de anexar fica no detalhe da tarefa, ao lado de "Adicionar subtarefa".
  if (!total && !uploads.length) return null;
  return (
    <section ref={section} className={`at at-${variant}`} aria-label={t("Anexos")}>
      <div className="at-h">
        <h3>{t("Anexos")}</h3>
        {total > 0 && <span className="sub">{total}</span>}
        {page?.offline && <span className="at-offline" role="status">{t("Sem conexão")}</span>}
      </div>
      {!page && !failed && <ListSkeleton kind="attachment" rows={Math.min(total, 4)} />}
      {failed && (
        <div className="at-row at-bad" role="alert">
          <span className="at-text"><strong>{t("Não foi possível carregar os anexos.")}</strong><span>{errorMessage(query.error)}</span></span>
          <button type="button" className="btn" disabled={query.loading} onClick={() => void query.reload()}>{t("Tentar de novo")}</button>
        </div>
      )}
      {photos.length > 0 && (
        <div className="at-photos">
          {shown.map((photo) => <PhotoTile key={photo.id} photo={photo} offline={page?.offline} onOpen={() => setViewing(photo.id)} />)}
          {shown.length < photos.length && (
            <button type="button" className="at-photo at-more" onClick={() => setAllPhotos(true)}
              aria-label={t("Mostrar mais {0} fotos", [photos.length - shown.length])}>+{photos.length - shown.length}</button>
          )}
        </div>
      )}
      {attachments.map((attachment) => attachment.kind === "image" ? null : attachment.kind === "audio"
        ? <AudioItem key={attachment.id} attachment={attachment} offline={page?.offline} />
        : <FileItem key={attachment.id} attachment={attachment} offline={page?.offline} />)}
      {uploads.map((upload) => <UploadItem key={upload.id} upload={upload} />)}
      <PhotoViewer photos={photos} id={viewing} onChange={setViewing} />
    </section>
  );
}

/** Situação do arquivo no desktop: ainda não enviado, recusado ou, sem conexão, fora deste computador. */
function useCopyState({ copy }: TaskAttachment, offline?: boolean) {
  const t = useT();
  if (copy?.error) return { tone: "bad", text: translateMessage(copy.error) } as const;
  if (copy?.pending) return { tone: "warn", text: t("Guardado aqui. Será enviado quando a conexão voltar.") } as const;
  if (offline && copy && !copy.stored) return { tone: "missing", text: t("Não está neste computador. Abre com conexão.") } as const;
}

function useAttachmentActions() {
  const t = useT();
  const app = useApp();
  return {
    download: (attachment: TaskAttachment) => app.run(() => api.attachments.download(attachment), {
      success: (saved) => saved ? t("“{0}” salvo em Downloads", [saved]) : "",
    }),
    remove: async (attachment: TaskAttachment) => {
      const ok = await app.confirm({
        title: t("Excluir “{0}”?", [attachment.name]), body: t("A exclusão é permanente e não dá para desfazer."),
        confirmLabel: t("Excluir"), danger: true,
      });
      if (ok) await app.run(() => removeAttachment(attachment));
      return ok;
    },
  };
}

/** A lista nunca baixa a foto original: sem miniatura, mostra um ícone até ela ser aberta. */
const Thumbnail = ({ photo: { thumbnail } }: { photo: TaskAttachment }) =>
  // A miniatura em base64 não é arrastada: outros apps a colariam como texto.
  thumbnail ? <img src={`data:image/jpeg;base64,${thumbnail}`} alt="" decoding="async" draggable={false} /> : <IconImage />;

function PhotoTile({ photo, offline, onOpen }: { photo: TaskAttachment; offline?: boolean; onOpen: () => void }) {
  const t = useT();
  const actions = useAttachmentActions();
  const state = useCopyState(photo, offline);
  const drag = attachmentDrag(photo, state?.tone !== "missing");
  const tile = state?.tone === "missing" ? (
    <div className={`at-photo${photo.thumbnail ? "" : " at-missing"}`} role="img" aria-label={`${photo.name}. ${state.text}`}
      data-tooltip={`${photo.name}. ${state.text}`}>
      {photo.thumbnail ? <><Thumbnail photo={photo} /><span className="at-badge" aria-hidden="true"><IconDownload /></span></>
        : <><IconDownload /><span aria-hidden="true">{t("Não está aqui")}</span></>}
    </div>
  ) : (
    <button type="button" className="at-photo" aria-label={state ? `${t("Abrir {0}", [photo.name])}. ${state.text}` : t("Abrir {0}", [photo.name])}
      data-tooltip={state ? `${photo.name}. ${state.text}` : photo.name} onClick={onOpen} {...drag}>
      {state && <span className={`at-badge ${state.tone}`} aria-hidden="true"><IconUpload /></span>}
      <Thumbnail photo={photo} />
    </button>
  );
  // O X aparece ao passar o mouse ou com o foco do teclado; no toque, exclui-se pela foto ampliada.
  return (
    <div className="at-photo-cell">
      {tile}
      <button type="button" className="at-photo-x" aria-label={t("Excluir {0}", [photo.name])} data-tooltip={t("Excluir")}
        onClick={() => void actions.remove(photo)}><IconX /></button>
    </div>
  );
}

function AudioItem({ attachment, offline }: { attachment: TaskAttachment; offline?: boolean }) {
  const t = useT();
  const toast = useToast();
  const actions = useAttachmentActions();
  const state = useCopyState(attachment, offline);
  const missing = state?.tone === "missing";
  const [wanted, setWanted] = useState(attachment.size <= EAGER_AUDIO_BYTES);
  const { content, error, retry } = useAttachmentContent(attachment, wanted && !missing);
  const requested = useRef(false);
  const title = attachment.name.replace(/\.[^.]{1,5}$/, "");
  useEffect(() => {
    if (!error || !requested.current) return;
    requested.current = false;
    toast(errorMessage(error), { bad: true });
  }, [error, toast]);
  return (
    <div className={`at-row at-audio${state?.tone === "bad" ? " at-bad" : ""}`}>
      <div className="at-audio-h">
        <strong title={attachment.name}>{title}</strong>
        <MenuButton label={t("Ações de {0}", [attachment.name])} items={() => [
          { label: t("Baixar"), icon: <IconDownload />, disabled: missing, accelerator: MENU_KEYS.download, onSelect: () => void actions.download(attachment) },
          "separator",
          { label: t("Excluir"), icon: <IconTrash />, danger: true, accelerator: MENU_KEYS.remove, onSelect: () => void actions.remove(attachment) },
        ]}><IconMore /></MenuButton>
      </div>
      {state && <span className={`at-state ${state.tone}`}>{state.text}</span>}
      {(!missing || content) && <AudioPlayer content={content} durationMs={attachment.durationMs} label={title} loading={wanted && !content && !error}
        onNeedContent={() => {
          requested.current = true;
          if (error) retry();
          setWanted(true);
        }} />}
    </div>
  );
}

function FileItem({ attachment, offline }: { attachment: TaskAttachment; offline?: boolean }) {
  const t = useT();
  const actions = useAttachmentActions();
  const state = useCopyState(attachment, offline);
  const extension = /\.([a-z0-9]{1,5})$/i.exec(attachment.name)?.[1].toUpperCase();
  return (
    <div className={`at-row${state?.tone === "bad" ? " at-bad" : ""}`} {...attachmentDrag(attachment, state?.tone !== "missing")}>
      <span className="at-ic" aria-hidden="true"><IconFile /></span>
      <span className="at-text">
        <strong title={attachment.name}>{attachment.name}</strong>
        <span>{[extension, formatBytes(attachment.size), attachment.durationMs && formatDuration(attachment.durationMs)].filter(Boolean).join(" · ")}</span>
        {state && <span className={`at-state ${state.tone}`}>{state.text}</span>}
      </span>
      <button type="button" className="icon-btn" aria-label={t("Baixar {0}", [attachment.name])} data-tooltip={t("Baixar")} disabled={state?.tone === "missing"}
        onClick={() => void actions.download(attachment)}><IconDownload /></button>
      <button type="button" className="icon-btn" aria-label={t("Excluir {0}", [attachment.name])} data-tooltip={t("Excluir")}
        onClick={() => void actions.remove(attachment)}><IconTrash /></button>
    </div>
  );
}

function UploadItem({ upload }: { upload: Upload }) {
  const t = useT();
  const maxBytes = useAttachmentMaxBytes();
  const { file, status, progress } = upload;
  const bad = status === "failed" || status === "rejected";
  const percent = progress === undefined ? undefined : Math.round(progress * 100);
  const tooLarge = upload.error instanceof ApiFailure && upload.error.code === "ATTACHMENT_TOO_LARGE";
  return (
    <div className={`at-row${bad ? " at-bad" : ""}`} data-upload="" role={bad ? "alert" : undefined}>
      <span className="at-ic" aria-hidden="true">{file.type.startsWith("image/") ? <IconImage /> : file.type.startsWith("audio/") ? <IconMic /> : <IconFile />}</span>
      <span className="at-text">
        <strong title={file.name}>{file.name}</strong>
        <span>{tooLarge ? t("Tem {0}. O limite é {1} por arquivo.", [formatBytes(file.size), formatBytes(maxBytes ?? attachmentLimits().maxBytes)])
          : bad ? errorMessage(upload.error)
            : status === "waiting" ? t("Na fila") : percent === undefined ? t("Enviando…") : t("Enviando, {0}%", [percent])}</span>
        {status === "sending" && (
          <span className={`at-progress${percent === undefined ? " unknown" : ""}`} role="progressbar" aria-label={t("Envio de {0}", [file.name])}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{ transform: `scaleX(${progress ?? 0.3})` }} /></span>
        )}
      </span>
      {status === "failed" && <button type="button" className="btn" onClick={() => retryUpload(upload)}>{t("Tentar de novo")}</button>}
      <button type="button" className="icon-btn" aria-label={bad ? t("Remover {0}", [file.name]) : t("Cancelar envio de {0}", [file.name])}
        onClick={() => discardUpload(upload)}><IconX /></button>
    </div>
  );
}

// ---------- Foto ampliada ----------

function PhotoViewer({ photos, id, onChange }: { photos: TaskAttachment[]; id: string | null; onChange: (id: string | null) => void }) {
  const t = useT();
  const index = photos.findIndex((photo) => photo.id === id);
  const photo = photos[index];
  const step = (offset: number) => {
    const next = photos[index + offset];
    if (next) onChange(next.id);
  };
  return (
    <Dialog open={!!photo} onClose={() => onChange(null)} title={photo?.name ?? t("Foto")} className="photo-viewer" hideHeader
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !event.currentTarget.contains(event.target as Node)) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }}>
      {photo && <OpenPhoto photo={photo} index={index} photos={photos} onChange={onChange} step={step} />}
    </Dialog>
  );
}

function OpenPhoto({ photo, index, photos, onChange, step }: {
  photo: TaskAttachment; index: number; photos: TaskAttachment[]; onChange: (id: string | null) => void; step: (offset: number) => void;
}) {
  const t = useT();
  const actions = useAttachmentActions();
  const toast = useToast();
  const { content, error, retry } = useAttachmentContent(photo);
  const [broken, setBroken] = useState<string | null>(null);
  const current = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const zoom = usePhotoZoom(canvas, image, photo.id);
  const systemDrag = attachmentDrag(photo);
  useEffect(() => { if (content) void addMissingThumbnail(photo, content.blob); }, [photo.id, content]);
  // Navegadores recentes devolvem uma Promise, que o efeito não pode repassar como limpeza.
  useEffect(() => { void current.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [photo.id]);
  const remove = async () => {
    const neighbor = photos[index + 1] ?? photos[index - 1];
    if (await actions.remove(photo)) onChange(neighbor?.id ?? null);
  };
  const shown = content && !error && broken !== photo.id;
  const copy = async () => {
    if (!content) return;
    try {
      await copyImage(content.blob);
      toast(t("Foto copiada"));
    } catch {
      toast(t("Não foi possível copiar a foto."), { bad: true });
    }
  };
  const { scale, x, y } = zoom.view;
  return (
    <div className="pv" onKeyDown={(event) => { if (event.currentTarget.contains(event.target as Node)) zoom.onKeyDown(event); }}>
      <div className="pv-h">
        <div className="at-text"><strong>{photo.name}</strong><span>{t("Foto {0} de {1}", [index + 1, photos.length])} · {formatBytes(photo.size)}</span></div>
        <button type="button" className="icon-btn" aria-label={t("Copiar {0}", [photo.name])} data-tooltip={t("Copiar")}
          disabled={!shown} onClick={() => void copy()}><IconClipboardCopy /></button>
        <button type="button" className="icon-btn" aria-label={t("Baixar {0}", [photo.name])} data-tooltip={t("Baixar")}
          onClick={() => void actions.download(photo)}><IconDownload /></button>
        <button type="button" className="icon-btn" aria-label={t("Excluir {0}", [photo.name])} data-tooltip={t("Excluir")}
          onClick={() => void remove()}><IconTrash /></button>
        <button type="button" className="icon-btn" aria-label={t("Fechar (Esc)")} data-autofocus onClick={() => onChange(null)}><IconX /></button>
      </div>
      <div className="pv-stage">
        <div ref={canvas} className="pv-canvas" tabIndex={-1} data-zoomed={zoom.zoomed || undefined} data-dragging={zoom.dragging || undefined}
          {...zoom.canvasProps}>
          {/* Sem zoom, a foto original pode ser arrastada para outro app; com zoom, arrastar move a foto. */}
          {shown && <img ref={image} src={content.url} alt={photo.name} draggable={!zoom.zoomed} data-animate={zoom.animate || undefined}
            onDragStart={(event) => {
              if (zoom.zoomed) return event.preventDefault();
              if (canDragFiles()) return systemDrag.onDragStart?.(event);
              // O Chromium entrega o arquivo com o nome original a quem aceita downloads, como o Finder.
              event.dataTransfer.setData("DownloadURL", `${content.blob.type || "application/octet-stream"}:${photo.name}:${content.url}`);
            }}
            style={{ transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})` }} onLoad={zoom.onImageLoad} onError={() => setBroken(photo.id)} />}
        </div>
        {error ? (
          <div className="pv-message" role="alert">{errorMessage(error)}<button type="button" className="btn" onClick={retry}>{t("Tentar de novo")}</button></div>
        ) : broken === photo.id ? <div className="pv-message" role="alert">{t("Não dá para mostrar esta foto aqui. Baixe o arquivo para abrir.")}</div>
          : (!content || !zoom.ready) && <Skeleton className="sk-photo"><SkeletonBlock width="100%" height={240} /></Skeleton>}
      </div>
      <div className="pv-controls">
        {photos.length > 1 && <button type="button" className="icon-btn pv-nav prev" aria-label={t("Foto anterior")}
          disabled={index === 0} onClick={() => step(-1)}><IconChevronLeft /></button>}
        {shown && zoom.ready && (
          // aria-disabled mantém o foco no botão quando a ação o desativa, e os atalhos continuam valendo.
          <div className="pv-tools" role="toolbar" aria-label={t("Zoom")}>
            <button type="button" className="icon-btn" aria-label={t("Diminuir zoom")} data-tooltip={`${t("Diminuir zoom")} (−)`} aria-keyshortcuts="-"
              aria-disabled={!zoom.zoomed} onClick={zoom.zoomOut}><IconZoomOut /></button>
            <span className="pv-level">{zoom.percent}%</span>
            <button type="button" className="icon-btn" aria-label={t("Aumentar zoom")} data-tooltip={`${t("Aumentar zoom")} (+)`} aria-keyshortcuts="+"
              aria-disabled={!zoom.canZoomIn} onClick={zoom.zoomIn}><IconZoomIn /></button>
            <span className="pv-sep" aria-hidden="true" />
            <button type="button" className="icon-btn" aria-label={t("Ajustar à tela")} data-tooltip={`${t("Ajustar à tela")} (0)`} aria-keyshortcuts="0"
              aria-disabled={!zoom.zoomed} onClick={zoom.fit}><IconFitScreen /></button>
            <button type="button" className="icon-btn" aria-label={t("Tamanho real")} data-tooltip={t("Tamanho real")}
              aria-disabled={zoom.percent === 100} onClick={zoom.actualSize}><IconActualSize /></button>
          </div>
        )}
        {photos.length > 1 && <button type="button" className="icon-btn pv-nav next" aria-label={t("Próxima foto")}
          disabled={index === photos.length - 1} onClick={() => step(1)}><IconChevronRight /></button>}
      </div>
      {photos.length > 1 && (
        <div className="pv-strip">
          {photos.map((item) => <StripPhoto key={item.id} photo={item} selected={item.id === photo.id} buttonRef={item.id === photo.id ? current : undefined}
            onOpen={() => onChange(item.id)} />)}
        </div>
      )}
    </div>
  );
}

function StripPhoto({ photo, selected, buttonRef, onOpen }: {
  photo: TaskAttachment; selected: boolean; buttonRef?: React.Ref<HTMLButtonElement>; onOpen: () => void;
}) {
  const t = useT();
  return (
    <button type="button" ref={buttonRef} className="at-photo" aria-label={t("Abrir {0}", [photo.name])} aria-current={selected || undefined} onClick={onOpen}>
      <Thumbnail photo={photo} />
    </button>
  );
}

// ---------- Criação de tarefa ----------

/** Arquivos escolhidos antes de a tarefa existir. São enviados depois que ela é criada. */
export function AttachmentTray({ files, onRemove }: { files: readonly PendingFile[]; onRemove: (id: string) => void }) {
  const t = useT();
  return (
    <ul className="at-tray" aria-label={t("Anexos desta tarefa")}>
      {files.map((pending) => <TrayItem key={pending.id} pending={pending} onRemove={() => onRemove(pending.id)} />)}
    </ul>
  );
}

function TrayItem({ pending: { file, durationMs }, onRemove }: { pending: PendingFile; onRemove: () => void }) {
  const t = useT();
  const image = file.type.startsWith("image/");
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!image) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file, image]);
  return (
    <li>
      {url ? <img src={url} alt="" onError={() => setUrl(undefined)} /> : file.type.startsWith("audio/") ? <IconMic /> : <IconFile />}
      <span className="at-text"><strong title={file.name}>{file.name}</strong><span>{durationMs === null ? formatBytes(file.size) : formatDuration(durationMs)}</span></span>
      <button type="button" className="icon-btn" aria-label={t("Remover {0}", [file.name])} onClick={onRemove}><IconX /></button>
    </li>
  );
}

/** Separa os arquivos que passam do limite antes de entrarem no rascunho. */
export function useAcceptFiles(onAccept: (files: PendingFile[]) => void) {
  const t = useT();
  const toast = useToast();
  const accountMaxBytes = useAttachmentMaxBytes();
  return (files: PendingFile[]) => {
    const maxBytes = accountMaxBytes ?? attachmentLimits().maxBytes;
    const accepted = files.filter(({ file }) => file.size <= maxBytes);
    const large = files.find(({ file }) => file.size > maxBytes);
    if (large) toast(t("“{0}” passa do limite de {1} por arquivo.", [large.file.name, formatBytes(maxBytes)]), { bad: true });
    if (accepted.length) onAccept(accepted);
  };
}
