import { attachmentKind, attachmentUploadFields, maxAttachmentsPerTask, normalizeContentType } from "@feito/core/domain/attachments";
import { ApiError, notFound } from "@feito/core/product/errors";
import type { TaskAttachment, TaskAttachments } from "@feito/core/types";
import { attachmentThumbnailInput, attachmentUpload } from "@feito/core/validation/product";
import type { Workspace } from "./local";

/** Dados do anexo gravados no banco deste computador. */
export type StoredAttachment = Omit<TaskAttachment, "kind" | "revision">;

/** Arquivos deste computador, separados por espaço e cifrados pelo armazenamento nativo. */
export type AttachmentFiles = {
  list(spaceId: string, taskId: string): Promise<StoredAttachment[]>;
  save(spaceId: string, attachment: StoredAttachment, file: Blob): Promise<"stored" | "task-missing" | "id-in-use">;
  /** Os bytes do arquivo, ou `null` quando o anexo não existe. */
  read(spaceId: string, id: string): Promise<ArrayBuffer | null>;
  /** Só para imagens que ainda não têm miniatura. Devolve o anexo, ou `null` quando ele não existe. */
  setThumbnail(spaceId: string, id: string, thumbnail: string): Promise<StoredAttachment | null>;
  remove(spaceId: string, id: string): Promise<boolean>;
};

/** O maior arquivo que o armazenamento nativo aceita. */
export const maxBytes = 200 * 1024 * 1024;

export type AttachmentRequest = {
  method: string;
  kind: string;
  id: string;
  action?: string;
  init: RequestInit;
};

export const attachmentDto = (attachment: StoredAttachment): TaskAttachment =>
  ({ ...attachment, kind: attachmentKind(attachment.contentType), revision: 1 });

export const attachmentLimit = () => new ApiError(422, "ATTACHMENT_LIMIT", "Esta tarefa atingiu o limite de anexos.");

/** Lê o envio da interface e aplica as mesmas regras do servidor. */
export function newAttachment(taskId: string, init: RequestInit, maxBytes: number): { attachment: StoredAttachment; file: Blob } {
  const headers = new Headers(init.headers);
  const upload = attachmentUpload.safeParse(attachmentUploadFields(headers));
  const file = init.body;
  if (!upload.success || !(file instanceof Blob)) throw new ApiError(422, "VALIDATION_FAILED", "Revise os campos enviados.");
  if (file.size > maxBytes) throw new ApiError(413, "ATTACHMENT_TOO_LARGE", "O arquivo excede o tamanho permitido.", { maxBytes });
  const { id, name, durationMs } = upload.data;
  const contentType = normalizeContentType(headers.get("content-type"), name);
  return {
    file,
    attachment: {
      id, taskId, name, contentType, size: file.size,
      durationMs: ["audio", "video"].includes(attachmentKind(contentType)) ? durationMs : null,
      thumbnail: null, createdAt: new Date().toISOString(),
    },
  };
}

export function thumbnailInput({ body }: RequestInit) {
  const input = attachmentThumbnailInput.safeParse(typeof body === "string" ? JSON.parse(body) : undefined);
  if (!input.success) throw new ApiError(422, "VALIDATION_FAILED", "Revise os campos enviados.");
  return input.data;
}

/** Responde às rotas de anexos do espaço local, com o mesmo contrato do servidor. */
export async function localAttachments(
  files: AttachmentFiles, spaceId: string, workspace: Workspace, { method, kind, id, action, init }: AttachmentRequest,
): Promise<Response> {
  if (kind === "attachments") {
    if (action === "content" && method === "GET") {
      const bytes = await files.read(spaceId, id);
      if (!bytes) throw notFound();
      return new Response(bytes);
    }
    if (action === "thumbnail" && method === "PUT") {
      const attachment = await files.setThumbnail(spaceId, id, thumbnailInput(init).thumbnail);
      if (!attachment) throw notFound();
      return Response.json(attachmentDto(attachment));
    }
    if (!action && method === "DELETE") {
      if (!await files.remove(spaceId, id)) throw notFound();
      return new Response(null, { status: 204 });
    }
    throw notFound();
  }

  const task = workspace.tasks.find((item) => item.id === id);
  if (!task) throw notFound();
  if (method === "GET") {
    const attachments = (await files.list(spaceId, id)).map(attachmentDto);
    return Response.json({ attachments, maxBytes, maxPerTask: maxAttachmentsPerTask } satisfies TaskAttachments);
  }
  if (method !== "POST") throw notFound();

  const { attachment, file } = newAttachment(id, init, maxBytes);
  if (workspace.projects.find((project) => project.id === task.projectId)?.data.archived) {
    throw new ApiError(409, "PROJECT_ARCHIVED", "O projeto está arquivado.");
  }
  const current = await files.list(spaceId, id);
  const existing = current.find((item) => item.id === attachment.id);
  // Repetir o envio devolve o anexo que já foi guardado.
  if (existing) return Response.json(attachmentDto(existing), { status: 201 });
  if (current.length >= maxAttachmentsPerTask) throw attachmentLimit();
  const saved = await files.save(spaceId, attachment, file);
  if (saved === "task-missing") throw notFound();
  if (saved === "id-in-use") throw new ApiError(409, "ATTACHMENT_ID_CONFLICT", "O identificador já foi usado em outra tarefa.");
  return Response.json(attachmentDto(attachment), { status: 201 });
}

/** Guarda os arquivos na memória. Usado na prévia do navegador e nos testes. */
export function memoryFiles(
  hasTask: (spaceId: string, taskId: string) => boolean,
  counted?: (spaceId: string, taskId: string, delta: 1 | -1) => void,
): AttachmentFiles {
  const stored = new Map<string, { attachment: StoredAttachment; file: Blob }>();
  const key = (spaceId: string, id: string) => `${spaceId}/${id}`;
  return {
    list: async (spaceId, taskId) => [...stored]
      .filter(([path, { attachment }]) => path === key(spaceId, attachment.id) && attachment.taskId === taskId)
      .map(([, { attachment }]) => attachment),
    async save(spaceId, attachment, file) {
      if (!hasTask(spaceId, attachment.taskId)) return "task-missing";
      if (stored.has(key(spaceId, attachment.id))) return "id-in-use";
      stored.set(key(spaceId, attachment.id), { attachment, file });
      counted?.(spaceId, attachment.taskId, 1);
      return "stored";
    },
    read: async (spaceId, id) => await stored.get(key(spaceId, id))?.file.arrayBuffer() ?? null,
    async setThumbnail(spaceId, id, thumbnail) {
      const item = stored.get(key(spaceId, id));
      if (!item || attachmentKind(item.attachment.contentType) !== "image") return null;
      item.attachment = { ...item.attachment, thumbnail: item.attachment.thumbnail ?? thumbnail };
      return item.attachment;
    },
    async remove(spaceId, id) {
      const item = stored.get(key(spaceId, id));
      if (!item) return false;
      stored.delete(key(spaceId, id));
      counted?.(spaceId, item.attachment.taskId, -1);
      return true;
    },
  };
}
