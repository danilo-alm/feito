import { requireOptionalNativeModule } from "expo";
import { Directory, File as FSFile, Paths } from "expo-file-system";
import type { TaskAttachment } from "@feito/core/types";
import { api, ApiFailure } from "@feito/ui/client/api";
import { attachmentFileName, type AttachmentFile, type PendingFile } from "@feito/ui/client/attachments";
import { cacheScope, onCacheClear } from "@feito/ui/client/store";

const previewModule = requireOptionalNativeModule<{ open(uri: string): Promise<void> }>("FeitoAttachmentPreview");
const downloads = new Map<string, Promise<FSFile>>();

const attachmentsDir = () => new Directory(Paths.cache, "attachments");

/** Downloads and caches an attachment under Caches so Quick Look and expo-audio can read it from disk. */
export function cacheAttachment(attachment: TaskAttachment): Promise<FSFile> {
  const dir = new Directory(attachmentsDir(), attachment.id);
  const file = new FSFile(dir, attachmentFileName(attachment.name));
  if (file.exists && file.size > 0) return Promise.resolve(file);

  const active = downloads.get(attachment.id);
  if (active) return active;

  const scope = cacheScope();
  const promise = (async () => {
    const bytes = await api.attachments.bytes(attachment.id);
    if (scope !== cacheScope()) throw new ApiFailure(409, "WORKSPACE_CHANGED", "O espaço de trabalho mudou.");
    dir.create({ intermediates: true, idempotent: true });
    file.create({ intermediates: true, overwrite: true });
    await file.write(new Uint8Array(bytes));
    return file;
  })().finally(() => {
    if (downloads.get(attachment.id) === promise) downloads.delete(attachment.id);
  });
  downloads.set(attachment.id, promise);
  return promise;
}

/** Opens an attachment with Quick Look (falling back to expo-file-system preview). */
export async function openAttachment(attachment: TaskAttachment): Promise<void> {
  const file = await cacheAttachment(attachment);
  if (previewModule) await previewModule.open(file.uri);
  else await file.preview({ title: attachment.name, mimeType: attachment.contentType });
}

function wrapFile(file: FSFile, name: string, type: string): AttachmentFile {
  return {
    name,
    size: file.size,
    type,
    arrayBuffer: () => file.arrayBuffer(),
    bytes: () => file.bytes(),
    slice: (start, end, contentType) => file.slice(start, end, contentType),
    stream: () => file.stream(),
    text: () => file.text(),
  };
}

/** Opens the system document picker and returns selected files ready to queue for upload. */
export async function pickAttachmentFiles(): Promise<PendingFile[]> {
  const result = await FSFile.pickFileAsync({ multipleFiles: true });
  if (result.canceled || !result.result.length) return [];
  return result.result.map((item) => ({
    id: crypto.randomUUID(),
    file: wrapFile(item, attachmentFileName(item.name), item.type || "application/octet-stream"),
    durationMs: null,
  }));
}

/** Wraps a recorded audio file on disk as a PendingFile for the shared upload queue. */
export function pendingAudioFile(uri: string, title: string, durationMs: number | null): PendingFile {
  const file = new FSFile(uri);
  return {
    id: crypto.randomUUID(),
    file: wrapFile(file, attachmentFileName(`${title}.m4a`), "audio/mp4"),
    durationMs,
  };
}

onCacheClear(() => {
  downloads.clear();
  try {
    const dir = attachmentsDir();
    if (dir.exists) dir.delete();
  } catch {
    // Cache cleanup is best-effort.
  }
});
