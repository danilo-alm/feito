import "server-only";
import { randomUUID } from "node:crypto";
import { and, count, eq, sql } from "drizzle-orm";
import type { AccountLimits, TaskAttachment } from "@feito/core/types";
import { requireRevision, writableProject } from "@feito/core/product/product-rules";
import { attachmentKind, maxAttachmentsPerTask } from "@feito/core/domain/attachments";
import { ApiError, notFound } from "@/server/errors";
import { attachmentsDisabled, storageFull } from "@/server/services/limits";
import type { Attachment } from "@/validation/attachment";
import type { Transaction } from "./client";
import { writeDesktopRevision } from "./desktop-journal";
import { readAttachmentRecord, readProjectRecord, type ProductAccess } from "./product";
import { productEncoder } from "./product-encoder";
import { withDekWrite, withProductReader, type ProductReader } from "./product-crypto";
import { attachmentObjects, projects, taskAttachments, tasks, type tenants } from "./schema";
import { advanceProductRevision, lockTenant, withTenant } from "./tenant";
import { ensureWorkspace } from "./workspace";


// An upload takes at most a few minutes. Past this, the cleanup may claim its object.
const uploadLease = sql`now() + interval '1 hour'`;

export function attachmentDto({ id, taskId, revision, data }: Attachment): TaskAttachment {
  const { name, contentType, size, durationMs, thumbnail, createdAt } = data;
  return { id, taskId, name, contentType, kind: attachmentKind(contentType), size, durationMs, thumbnail, createdAt, revision };
}

const unavailableObject = () => new ApiError(503, "ATTACHMENTS_UNAVAILABLE", "O envio expirou. Tente novamente.");

async function findAttachment(tx: Transaction, reader: ProductReader, id: string) {
  const [row] = await tx.select().from(taskAttachments).where(eq(taskAttachments.id, id));
  return row && readAttachmentRecord(reader, row);
}

async function requireWritableTask(tx: Transaction, reader: ProductReader, taskId: string) {
  const [row] = await tx.select({ project: projects }).from(tasks)
    .innerJoin(projects, and(eq(projects.tenantId, tasks.tenantId), eq(projects.id, tasks.projectId)))
    .where(eq(tasks.id, taskId));
  if (!row) throw notFound();
  writableProject(await readProjectRecord(reader, row.project));
}

/** Repeating an upload finds its attachment. The same ID on another task is a client mistake. */
function sameTask(attachment: Attachment, taskId: string) {
  if (attachment.taskId !== taskId) {
    throw new ApiError(409, "ATTACHMENT_ID_CONFLICT", "O identificador já foi usado em outra tarefa.");
  }
  return attachment;
}

async function requireRoom(tx: Transaction, taskId: string) {
  const [{ total }] = await tx.select({ total: count() }).from(taskAttachments).where(eq(taskAttachments.taskId, taskId));
  if (total >= maxAttachmentsPerTask) {
    throw new ApiError(422, "ATTACHMENT_LIMIT", "Esta tarefa atingiu o limite de anexos.");
  }
}

/** Limits of the account for a new attachment. Under the lock of `finishUpload`, parallel uploads cannot pass them together. */
async function requireSpace(tx: Transaction, limits: AccountLimits, size: number) {
  if (!limits.attachments) throw attachmentsDisabled();
  if (limits.storageBytes === null) return;
  const [{ used }] = await tx.select({ used: sql<string>`coalesce(sum(${taskAttachments.sizeBytes}), 0)` }).from(taskAttachments);
  if (Number(used) + size > limits.storageBytes) throw storageFull(limits.storageBytes);
}

/** `countOf` names the task whose attachment count changed, which replicas receive with the revision. */
async function advanceRevision(tx: Transaction, tenant: typeof tenants.$inferSelect, countOf?: string) {
  await writeDesktopRevision(tx, tenant.id, tenant.productRevision + 1, countOf ? { attachmentCounts: [countOf] } : {});
  await advanceProductRevision(tx, tenant);
}

export async function listAttachments({ db, keys, tenantId }: ProductAccess, taskId: string) {
  await ensureWorkspace({ db, keys, tenantId });
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const [task] = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, taskId));
    if (!task) throw notFound();
    const rows = await tx.select().from(taskAttachments).where(eq(taskAttachments.taskId, taskId));
    const attachments: Attachment[] = [];
    for (const row of rows) attachments.push(await readAttachmentRecord(reader, row));
    return attachments.sort((a, b) =>
      a.data.createdAt.localeCompare(b.data.createdAt) || a.id.localeCompare(b.id));
  }), { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function readAttachment({ db, keys, tenantId }: ProductAccess, id: string) {
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const attachment = await findAttachment(tx, reader, id);
    if (!attachment) throw notFound();
    return attachment;
  }));
}

/** Checks the rules before any byte is stored and registers the object that the upload will create. */
export async function startUpload(
  { db, keys, tenantId }: ProductAccess, taskId: string, id: string, limits: AccountLimits, size: number,
): Promise<{ existing: Attachment } | { objectKey: string }> {
  await ensureWorkspace({ db, keys, tenantId });
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const existing = await findAttachment(tx, reader, id);
    if (existing) return { existing: sameTask(existing, taskId) };
    await requireWritableTask(tx, reader, taskId);
    await requireRoom(tx, taskId);
    await requireSpace(tx, limits, size);
    const objectKey = randomUUID();
    await tx.insert(attachmentObjects).values({ tenantId, objectKey, notBefore: uploadLease });
    return { objectKey };
  }));
}

/** Turns a stored object into an attachment. Checks the rules again: the upload ran without holding any lock. */
export async function finishUpload({ db, keys, tenantId }: ProductAccess, attachment: Attachment, limits: AccountLimits) {
  const { id, taskId, objectKey } = attachment;
  return withDekWrite(db, keys, tenantId, 1, (tx, version, dek, tenant) =>
    withProductReader(tx, keys, tenantId, async (reader) => {
      const existing = await findAttachment(tx, reader, id);
      if (existing) {
        // A concurrent repetition finished first. This object goes to the cleanup.
        sameTask(existing, taskId);
        await tx.update(attachmentObjects).set({ notBefore: sql`now()` }).where(eq(attachmentObjects.objectKey, objectKey));
        return existing;
      }
      await requireWritableTask(tx, reader, taskId);
      await requireRoom(tx, taskId);
      await requireSpace(tx, limits, attachment.data.size);
      const reserved = await tx.delete(attachmentObjects)
        .where(and(eq(attachmentObjects.objectKey, objectKey), eq(attachmentObjects.attempts, 0)))
        .returning({ key: attachmentObjects.objectKey });
      if (!reserved.length) throw unavailableObject();
      await tx.insert(taskAttachments).values({
        tenantId, sizeBytes: attachment.data.size, ...productEncoder(tenantId, version, dek.key).attachment(attachment),
      });
      await advanceRevision(tx, tenant, taskId);
      return attachment;
    }, { version, dek }));
}

/** Hands a failed upload to the cleanup. The delay covers a storage that is still finishing the write. */
export function abandonUpload({ db, tenantId }: ProductAccess, objectKey: string) {
  return withTenant(db, tenantId, (tx) => tx.update(attachmentObjects)
    .set({ notBefore: sql`now() + interval '5 minutes'` }).where(eq(attachmentObjects.objectKey, objectKey)));
}

/** Rewrites the metadata of an attachment. `change` answers with nothing when there is nothing to write. */
async function editAttachment(
  { db, keys, tenantId }: ProductAccess, id: string, change: (attachment: Attachment) => Partial<Attachment["data"]> | undefined,
) {
  await ensureWorkspace({ db, keys, tenantId });
  return withDekWrite(db, keys, tenantId, 1, (tx, version, dek, tenant) =>
    withProductReader(tx, keys, tenantId, async (reader) => {
      const attachment = await findAttachment(tx, reader, id);
      if (!attachment) throw notFound();
      await requireWritableTask(tx, reader, attachment.taskId);
      const data = change(attachment);
      if (!data) return attachment;
      const next = { ...attachment, revision: attachment.revision + 1, data: { ...attachment.data, ...data } };
      const { id: _id, taskId: _taskId, objectKey: _objectKey, ...encrypted } =
        productEncoder(tenantId, version, dek.key).attachment(next);
      await tx.update(taskAttachments).set(encrypted).where(eq(taskAttachments.id, id));
      await advanceRevision(tx, tenant);
      return next;
    }, { version, dek }));
}

export function renameAttachment(access: ProductAccess, id: string, name: string, revision: number) {
  return editAttachment(access, id, (attachment) => {
    requireRevision(attachment, revision, () => attachmentDto(attachment));
    return attachment.data.name === name ? undefined : { name };
  });
}

/** The file never changes, so the first thumbnail stays and repeating the request is harmless. */
export function setAttachmentThumbnail(access: ProductAccess, id: string, thumbnail: string) {
  return editAttachment(access, id, ({ data }) => {
    if (attachmentKind(data.contentType) !== "image") {
      throw new ApiError(422, "VALIDATION_FAILED", "Só imagens têm miniatura.");
    }
    return data.thumbnail ? undefined : { thumbnail };
  });
}

/** The trigger on the table schedules the removal of the object. */
export async function deleteAttachment({ db, keys, tenantId }: ProductAccess, id: string) {
  await ensureWorkspace({ db, keys, tenantId });
  await withTenant(db, tenantId, async (tx) => {
    const tenant = await lockTenant(tx, tenantId);
    const taskId = await withProductReader(tx, keys, tenantId, async (reader) => {
      const [row] = await tx.select({ taskId: taskAttachments.taskId }).from(taskAttachments).where(eq(taskAttachments.id, id));
      if (!row) throw notFound();
      await requireWritableTask(tx, reader, row.taskId);
      return row.taskId;
    });
    await tx.delete(taskAttachments).where(eq(taskAttachments.id, id));
    await advanceRevision(tx, tenant, taskId);
  });
}
