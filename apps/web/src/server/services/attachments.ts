import "server-only";
import { randomBytes } from "node:crypto";
import type { Attachments } from "@/server/attachments/runtime";
import { attachmentKind, maxAttachmentsPerTask, normalizeContentType } from "@feito/core/domain/attachments";
import { contentDisposition, parseRange } from "@/server/attachments/media";
import { isStorageError } from "@/server/attachments/object-store";
import { openAttachment, sealAttachment, sealedRange, sealedSize } from "@/server/crypto/attachment";
import {
  abandonUpload, attachmentDto, finishUpload, listAttachments, readAttachment, startUpload,
} from "@/server/db/attachments";
import type { AttachmentAccess } from "@/server/http/attachment-route";
import type { ProductAccess } from "@/server/db/product";
import { ApiError } from "@/server/errors";
import { errorDiagnostics } from "@/server/error-diagnostics";
import { logger } from "@/server/logger";

// Node closes requests that take more than 5 minutes to arrive. Ending first gives a clear answer.
const UPLOAD_TIMEOUT_MS = 285_000;
const UPLOAD_IDLE_TIMEOUT_MS = 30_000;

const attachmentsUnavailable = () =>
  new ApiError(503, "ATTACHMENTS_UNAVAILABLE", "O armazenamento de anexos está indisponível.");
const tooLarge = (maxBytes: number) =>
  new ApiError(413, "ATTACHMENT_TOO_LARGE", "O arquivo excede o tamanho permitido.", { maxBytes });
const interrupted = () => new ApiError(400, "UPLOAD_INTERRUPTED", "O envio não chegou completo. Tente novamente.");

/** Storage failures become a 503. The log has only the driver code and the HTTP status. */
async function withStorage<T>(operation: string, run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (!isStorageError(error)) throw error;
    logger.error({ operation, code: "ATTACHMENTS_UNAVAILABLE", storageStatus: error.status, error: errorDiagnostics(error) });
    throw attachmentsUnavailable();
  }
}

export async function listTaskAttachments(access: ProductAccess, { maxBytes }: Attachments, taskId: string) {
  const attachments = await listAttachments(access, taskId);
  return { attachments: attachments.map(attachmentDto), maxBytes, maxPerTask: maxAttachmentsPerTask };
}

/** The file size comes from Content-Length: the blocks and the storage request depend on it. */
function declaredSize(request: Request, maxBytes: number) {
  const header = request.headers.get("content-length");
  if (!header || !/^\d+$/.test(header)) throw new ApiError(411, "LENGTH_REQUIRED", "Informe o tamanho do arquivo em Content-Length.");
  const size = Number(header);
  if (size > maxBytes) throw tooLarge(maxBytes);
  return size;
}

/** Yields the request body, which must have exactly `size` bytes and keep arriving. */
async function* readUpload(request: Request, size: number, maxBytes: number): AsyncGenerator<Uint8Array> {
  if (!request.body) {
    if (size) throw interrupted();
    return;
  }
  const reader = request.body.getReader();
  const deadline = Date.now() + UPLOAD_TIMEOUT_MS;
  let bytes = 0;
  let timedOut = false;
  let done = false;
  try {
    for (;;) {
      const timer = setTimeout(() => {
        timedOut = true;
        void reader.cancel().catch(() => {});
      }, Math.max(0, Math.min(UPLOAD_IDLE_TIMEOUT_MS, deadline - Date.now())));
      const next = await reader.read().catch(() => { throw interrupted(); }).finally(() => clearTimeout(timer));
      if (timedOut) throw new ApiError(408, "UPLOAD_TIMEOUT", "O envio demorou demais. Tente novamente.");
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > maxBytes) throw tooLarge(maxBytes);
      if (bytes > size) throw interrupted();
      yield next.value;
    }
    if (bytes !== size) throw interrupted();
    done = true;
  } finally {
    if (!done) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export type UploadInput = { id: string; name: string; durationMs: number | null };

/**
 * Streams the body to the storage, sealing it block by block, and only then creates the attachment.
 * No transaction stays open during the transfer. `reauthorize` checks the session again before the write.
 */
export async function uploadAttachment(
  request: Request, access: AttachmentAccess, attachments: Attachments, taskId: string, input: UploadInput,
  reauthorize: () => Promise<AttachmentAccess>,
) {
  const maxBytes = access.limits.fileBytes ?? attachments.maxBytes;
  const size = declaredSize(request, maxBytes);
  const upload = await startUpload(access, taskId, input.id, access.limits, size);
  if ("existing" in upload) {
    void request.body?.cancel().catch(() => {});
    return attachmentDto(upload.existing);
  }

  const { objectKey } = upload;
  const key = randomBytes(32);
  try {
    const cipher = { key, tenantId: access.tenantId, attachmentId: input.id, size };
    await withStorage("attachment_put", () => attachments.store.put(
      objectKey, sealedSize(size), sealAttachment(cipher, readUpload(request, size, maxBytes)),
    ));
    const contentType = normalizeContentType(request.headers.get("content-type"), input.name);
    const playable = ["audio", "video"].includes(attachmentKind(contentType));
    const current = await reauthorize();
    return attachmentDto(await finishUpload(current, {
      id: input.id, taskId, objectKey, revision: 1,
      data: {
        name: input.name, contentType, size, durationMs: playable ? input.durationMs : null, thumbnail: null,
        createdAt: new Date().toISOString(), key: key.toString("base64"),
      },
    }, current.limits));
  } catch (error) {
    // Without this, the cleanup still takes the object when the upload lease ends.
    await abandonUpload(access, objectKey).catch(() => {});
    throw error;
  } finally {
    key.fill(0);
  }
}

/** Opens the first block before answering, so a missing or altered object never looks like a success. */
async function openContent(
  access: ProductAccess, { store }: Attachments, attachment: Awaited<ReturnType<typeof readAttachment>>,
  range: { start: number; end: number },
) {
  const { size, key } = attachment.data;
  const cipher = { key: Buffer.from(key, "base64"), tenantId: access.tenantId, attachmentId: attachment.id, size };
  const blocks = openAttachment(cipher, range, await store.get(attachment.objectKey, sealedRange(size, range)));
  let first: IteratorResult<Buffer> | undefined = await blocks.next();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = first ?? await blocks.next();
        first = undefined;
        if (next.done) controller.close();
        else if (next.value.length) controller.enqueue(next.value);
        else await this.pull!(controller); // Only an empty file has an empty block.
      } catch (error) {
        logger.error({ operation: "attachment_stream", code: "ATTACHMENT_STREAM_FAILED", error: errorDiagnostics(error) });
        controller.error(error);
      }
    },
    async cancel() {
      await blocks.return(undefined);
    },
  }, { highWaterMark: 0 });
}

/** Reads a whole attachment into memory, for assistants. The caller checks the size first. */
export async function readAttachmentBytes(access: ProductAccess, attachments: Attachments, id: string) {
  const attachment = await readAttachment(access, id);
  const { size } = attachment.data;
  if (!size) return new Uint8Array();
  const content = await withStorage("attachment_get", () => openContent(access, attachments, attachment, { start: 0, end: size - 1 }));
  return new Uint8Array(await new Response(content).arrayBuffer());
}

export async function attachmentContent(request: Request, access: ProductAccess, attachments: Attachments, id: string, download: boolean) {
  const attachment = await readAttachment(access, id);
  const { name, contentType, size } = attachment.data;
  const inline = attachmentKind(contentType) !== "file";
  const headers = new Headers({
    "Content-Type": inline ? contentType : "application/octet-stream",
    "Content-Disposition": contentDisposition(name, inline && !download),
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  });
  const range = parseRange(request.headers.get("range"), size);
  if (range === null) {
    throw new ApiError(416, "RANGE_NOT_SATISFIABLE", "O intervalo pedido não existe no arquivo.", undefined, {
      "Content-Range": `bytes */${size}`,
    });
  }
  const selected = range ?? { start: 0, end: size - 1 };
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  const body = request.method === "HEAD" ? null
    : await withStorage("attachment_get", () => openContent(access, attachments, attachment, selected));
  return new Response(body, { status: range ? 206 : 200, headers });
}
