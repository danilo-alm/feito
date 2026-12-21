import "server-only";
import { Temporal } from "@js-temporal/polyfill";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type {
  AccountLimits, AttachmentRemoval, AttachmentRemovalPreview, AttachmentRetentionDays, AttachmentStorage, StoredAttachment,
} from "@feito/core/types";
import type { Project, Task } from "@feito/core/domain/product";
import type { KeyConfig } from "@/server/crypto/config";
import type { Database, Transaction } from "./client";
import { writeDesktopRevision } from "./desktop-journal";
import { referenceDate } from "@feito/core/domain/preferences";
import {
  readAttachmentRecord, readPreferenceRecord, readProjectRecord, readTaskRecord, type ProductAccess,
} from "./product";
import { withProductReader, type ProductReader } from "./product-crypto";
import { preferences, projects, taskAttachments, tasks, tenants } from "./schema";
import { advanceProductRevision, lockTenant, withTenant } from "./tenant";
import { ensureWorkspace } from "./workspace";

const LARGEST = 5;

type Row = { id: string; taskId: string; sizeBytes: number | null };
type Owner = { task: Task; project: Project };

/** Attachment rows with the decrypted task and project of each. Only tasks that have attachments are opened. */
async function readOwners(tx: Transaction, reader: ProductReader) {
  const rows: Row[] = await tx.select({ id: taskAttachments.id, taskId: taskAttachments.taskId, sizeBytes: taskAttachments.sizeBytes })
    .from(taskAttachments);
  const taskIds = [...new Set(rows.map(({ taskId }) => taskId))];
  const owners = new Map<string, Owner>();
  if (!taskIds.length) return { rows, owners };
  const taskRows = await tx.select().from(tasks).where(inArray(tasks.id, taskIds));
  const projectIds = [...new Set(taskRows.map(({ projectId }) => projectId))];
  const projectRows = await tx.select().from(projects).where(inArray(projects.id, projectIds));
  const projectsById = new Map<string, Project>();
  for (const row of projectRows) projectsById.set(row.id, await readProjectRecord(reader, row));
  for (const row of taskRows) {
    owners.set(row.id, { task: await readTaskRecord(reader, row), project: projectsById.get(row.projectId)! });
  }
  return { rows, owners };
}

/** Completed one-off task in an active project, completed `days` or more before `today`, a civil date in `timezone`. */
function removable({ task, project }: Owner, days: AttachmentRetentionDays, timezone: string, today: string) {
  const { completedAt, recurrenceRule } = task.data;
  if (!completedAt || recurrenceRule || project.data.archived) return false;
  const completed = Temporal.Instant.from(completedAt).toZonedDateTimeISO(timezone).toPlainDate();
  return Temporal.PlainDate.compare(completed, Temporal.PlainDate.from(today).subtract({ days })) <= 0;
}

/** Today in the account's time zone. `now` is a parameter so that tests can move it. */
async function readToday(tx: Transaction, reader: ProductReader, now: Temporal.Instant) {
  const [preference] = await tx.select().from(preferences);
  if (!preference) throw new Error("Preferências indisponíveis.");
  const { timezone } = await readPreferenceRecord(reader, preference);
  return { timezone, today: referenceDate(timezone, now) };
}

async function largest(tx: Transaction, reader: ProductReader, rows: Row[], owners: Map<string, Owner>) {
  const top = rows.filter(({ sizeBytes }) => sizeBytes !== null)
    .sort((a, b) => b.sizeBytes! - a.sizeBytes! || a.id.localeCompare(b.id)).slice(0, LARGEST);
  if (!top.length) return [];
  const records = await tx.select().from(taskAttachments).where(inArray(taskAttachments.id, top.map(({ id }) => id)))
    .orderBy(desc(taskAttachments.sizeBytes), taskAttachments.id);
  const result: StoredAttachment[] = [];
  for (const row of records) {
    const { data } = await readAttachmentRecord(reader, row);
    const { task } = owners.get(row.taskId)!;
    result.push({
      id: row.id, taskId: row.taskId, name: data.name, size: row.sizeBytes!,
      taskTitle: task.data.title, completedAt: task.data.completedAt,
    });
  }
  return result;
}

const sum = (rows: Row[]) => rows.reduce((total, { sizeBytes }) => total + (sizeBytes ?? 0), 0);

export async function readAttachmentStorage(
  { db, keys, tenantId }: ProductAccess, limits: AccountLimits,
): Promise<AttachmentStorage> {
  await ensureWorkspace({ db, keys, tenantId });
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const [tenant] = await tx.select({ days: tenants.attachmentRetentionDays }).from(tenants);
    const { rows, owners } = await readOwners(tx, reader);
    const groups = { open: [] as Row[], completed: [] as Row[], archived: [] as Row[] };
    for (const row of rows) {
      const { task, project } = owners.get(row.taskId)!;
      groups[project.data.archived ? "archived" : task.data.completedAt ? "completed" : "open"].push(row);
    }
    return {
      bytes: sum(rows), count: rows.length, taskCount: owners.size,
      open: sum(groups.open), completed: sum(groups.completed), archived: sum(groups.archived),
      measuring: rows.filter(({ sizeBytes }) => sizeBytes === null).length,
      largest: await largest(tx, reader, rows, owners),
      retentionDays: (tenant?.days ?? null) as AttachmentRetentionDays | null,
      limitBytes: limits.storageBytes, allowed: limits.attachments,
    };
  }), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function selectRemovable(tx: Transaction, reader: ProductReader, days: AttachmentRetentionDays, now: Temporal.Instant) {
  const { timezone, today } = await readToday(tx, reader, now);
  const { rows, owners } = await readOwners(tx, reader);
  const due = rows.filter(({ taskId }) => removable(owners.get(taskId)!, days, timezone, today));
  const taskIds = new Set(due.map(({ taskId }) => taskId));
  return { due, owners: new Map([...owners].filter(([id]) => taskIds.has(id))) };
}

export async function previewAttachmentRemoval(
  { db, keys, tenantId }: ProductAccess, olderThanDays: AttachmentRetentionDays, now = Temporal.Now.instant(),
): Promise<AttachmentRemovalPreview> {
  await ensureWorkspace({ db, keys, tenantId });
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const { due, owners } = await selectRemovable(tx, reader, olderThanDays, now);
    return {
      olderThanDays, count: due.length, bytes: sum(due), taskCount: owners.size,
      largest: await largest(tx, reader, due, owners),
    };
  }), { isolationLevel: "repeatable read", accessMode: "read only" });
}

/**
 * Deletes in one transaction the attachments that qualify when it runs, which may differ from an
 * earlier preview. The trigger on the table schedules the removal of the objects.
 */
async function removeIn(tx: Transaction, keys: KeyConfig, tenantId: string, days: AttachmentRetentionDays, now: Temporal.Instant) {
  const tenant = await lockTenant(tx, tenantId);
  const { due } = await withProductReader(tx, keys, tenantId, (reader) => selectRemovable(tx, reader, days, now));
  if (!due.length) return { count: 0, bytes: 0 };
  await tx.delete(taskAttachments).where(inArray(taskAttachments.id, due.map(({ id }) => id)));
  const taskIds = [...new Set(due.map(({ taskId }) => taskId))];
  await writeDesktopRevision(tx, tenantId, tenant.productRevision + 1, { attachmentCounts: taskIds });
  await advanceProductRevision(tx, tenant);
  return { count: due.length, bytes: sum(due) };
}

export async function removeCompletedAttachments(
  { db, keys, tenantId }: ProductAccess, olderThanDays: AttachmentRetentionDays, now = Temporal.Now.instant(),
): Promise<AttachmentRemoval> {
  await ensureWorkspace({ db, keys, tenantId });
  return withTenant(db, tenantId, (tx) => removeIn(tx, keys, tenantId, olderThanDays, now));
}

export async function setAttachmentRetention({ db, keys, tenantId }: ProductAccess, days: AttachmentRetentionDays | null) {
  await ensureWorkspace({ db, keys, tenantId });
  await withTenant(db, tenantId, (tx) => tx.update(tenants).set({ attachmentRetentionDays: days }).where(eq(tenants.id, tenantId)));
}

const SIZE_BATCH = 50;

/**
 * Fills the size of attachments sent before the size had a column, from the size of their objects.
 * Stops at the first storage failure and leaves the rest for the next run.
 */
async function measure(db: Database, tenantId: string, size: (key: string) => Promise<number | undefined>,
  original: (sealed: number) => number | undefined) {
  let measured = 0;
  for (;;) {
    const pending = await withTenant(db, tenantId, (tx) => tx.select({ id: taskAttachments.id, objectKey: taskAttachments.objectKey })
      .from(taskAttachments).where(isNull(taskAttachments.sizeBytes)).limit(SIZE_BATCH));
    if (!pending.length) return measured;
    let changed = 0;
    for (const { id, objectKey } of pending) {
      const sealed = await size(objectKey);
      // A missing or foreign object counts as empty: its content is already unreadable.
      const bytes = sealed === undefined ? 0 : original(sealed) ?? 0;
      const [updated] = await withTenant(db, tenantId, (tx) => tx.update(taskAttachments).set({ sizeBytes: bytes })
        .where(and(eq(taskAttachments.id, id), isNull(taskAttachments.sizeBytes))).returning({ id: taskAttachments.id }));
      if (updated) changed++;
    }
    measured += changed;
    if (pending.length < SIZE_BATCH) return measured;
  }
}

/** Measures the attachments without a size and applies each account's removal rule. */
export async function runStorageJobs(db: Database, keys: KeyConfig, storage: {
  size: (key: string) => Promise<number | undefined>; original: (sealed: number) => number | undefined; retention: boolean;
  now?: Temporal.Instant;
}) {
  const { rows } = await db.execute<{ tenant_id: string }>(
    sql`select tenant_id from domain.attachment_storage_tenants() as due(tenant_id)`,
  );
  let measured = 0;
  let removed = 0;
  for (const { tenant_id: tenantId } of rows) {
    measured += await measure(db, tenantId, storage.size, storage.original);
    if (!storage.retention) continue;
    removed += await withTenant(db, tenantId, async (tx) => {
      const [tenant] = await tx.select({ days: tenants.attachmentRetentionDays }).from(tenants);
      const days = tenant?.days as AttachmentRetentionDays | null | undefined;
      return days ? (await removeIn(tx, keys, tenantId, days, storage.now ?? Temporal.Now.instant())).count : 0;
    });
  }
  return { measured, removed };
}
