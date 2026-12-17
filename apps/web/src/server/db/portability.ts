import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { defaultPreferences } from "@feito/core/domain/preferences";
import { inboxName } from "@feito/core/domain/product";
import { isUntouchedStarter, starterCounts } from "@feito/core/product/starter";
import { notFound } from "@/server/errors";
import { countsFor, type PortableDocument } from "@/server/portability/document";
import { remapForImport } from "@/server/portability/remap";
import { invalidImport } from "@/server/portability/token";
import { importCounts } from "@/validation/portability";
import { defaultsForView } from "@feito/core/validation/product";
import { matchingLabels, mergeForImport, mergeTarget } from "@feito/core/portability/merge";
import type { RestoreDestination, RestoreOptions } from "@feito/core/types";
import type { Transaction } from "./client";
import {
  readLabelRecord, readPreferenceRecord, readProjectRecord, readSectionRecord, readTaskRecord, type ProductAccess,
} from "./product";
import { insertProduct, productEncoder } from "./product-encoder";
import { withDekWrite, withProductReader, type ProductReader } from "./product-crypto";
import { focusSessions, importOperations, labels, preferences, projects, sections, tasks, tenants } from "./schema";
import { advanceProductRevision, withTenant } from "./tenant";
import { bootstrapWorkspace, writePreferences } from "./workspace";

const readOnlySnapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
type Workspace = { inboxId: string; inboxRevision: number; preferenceRevision: number };
type Destination = { kind: "unprovisioned" } | Workspace & { kind: "empty" | "filled" };

/** True when the account has nothing besides the Inbox, or only the initial content, unchanged. */
async function hasOnlyStarter(tx: Transaction, reader: ProductReader, projectRows: (typeof projects.$inferSelect)[]) {
  const extras = await tx.execute<{ present: boolean }>(sql`
    select exists (select 1 from domain.labels)
      or exists (select 1 from domain.completed_occurrences)
      or exists (select 1 from domain.task_comments)
      or exists (select 1 from domain.task_attachments)
      or exists (select 1 from domain.focus_sessions)
      or exists (select 1 from domain.project_shares) as present
  `);
  if (extras.rows[0].present) return false;
  const sectionRows = await tx.select().from(sections).limit(starterCounts.sections + 1);
  const taskRows = await tx.select().from(tasks).limit(starterCounts.tasks + 1);
  if (!projectRows.length && !sectionRows.length && !taskRows.length) return true;
  // Only a workspace of the same size is worth decrypting.
  if (projectRows.length !== starterCounts.projects || sectionRows.length !== starterCounts.sections
    || taskRows.length !== starterCounts.tasks) return false;
  return isUntouchedStarter({
    projects: await Promise.all(projectRows.map((row) => readProjectRecord(reader, row))),
    sections: await Promise.all(sectionRows.map((row) => readSectionRecord(reader, row))),
    tasks: await Promise.all(taskRows.map((row) => readTaskRecord(reader, row))),
  });
}

async function inspectDestination(tx: Transaction, reader: ProductReader): Promise<Destination> {
  const rows = await tx.select().from(projects).limit(starterCounts.projects + 2);
  if (!rows.length) {
    const [tenant] = await tx.select({ id: tenants.id }).from(tenants);
    if (tenant) throw new Error("Entrada indisponível.");
    return { kind: "unprovisioned" };
  }
  const [inboxRow] = await tx.select().from(projects).where(eq(projects.isInbox, true));
  const [preference] = await tx.select().from(preferences);
  if (!inboxRow) throw new Error("Entrada indisponível.");
  if (!preference) throw new Error("Preferências indisponíveis.");
  const workspace = { inboxId: inboxRow.id, inboxRevision: inboxRow.revision, preferenceRevision: preference.revision };
  if (!await hasOnlyStarter(tx, reader, rows.filter((row) => !row.isInbox))) return { kind: "filled", ...workspace };
  const settings = await readPreferenceRecord(reader, preference);
  const project = await readProjectRecord(reader, inboxRow);
  const untouched = settings.theme === defaultPreferences.theme
    && !project.data.archived && project.data.name === inboxName
    && project.data.view.layout === defaultsForView.layout && project.data.view.sortMode === defaultsForView.sortMode
    && project.data.view.showCompleted === defaultsForView.showCompleted;
  return { kind: untouched ? "empty" : "filled", ...workspace };
}

/** What the restoration preview shows about the open space. */
export async function describeDestination(
  { db, keys, tenantId }: ProductAccess, document: PortableDocument | null,
): Promise<RestoreDestination> {
  return withTenant(db, tenantId, (tx) => withProductReader(tx, keys, tenantId, async (reader) => {
    const status = await inspectDestination(tx, reader);
    const [counts] = (await tx.execute<{ projects: number; tasks: number; attachments: number; shared: number }>(sql`
      select (select count(*) from domain.projects where not is_inbox)::int as projects,
        (select count(*) from domain.tasks)::int as tasks,
        (select count(*) from domain.task_attachments)::int as attachments,
        (select count(*) from domain.project_shares)::int as shared
    `)).rows;
    const current = document?.labels.length
      ? await Promise.all((await tx.select().from(labels)).map((row) => readLabelRecord(reader, row))) : [];
    return {
      empty: status.kind !== "filled",
      projects: counts.projects, tasks: counts.tasks, attachments: counts.attachments, sharedProjects: counts.shared,
      matchingLabels: document ? matchingLabels(document, current) : 0,
    };
  }), readOnlySnapshot);
}

export async function findReceipt(tx: Transaction, operationId: string) {
  const [row] = await tx.select().from(importOperations).where(eq(importOperations.operationId, operationId));
  if (!row) return null;
  const summary = importCounts.parse(row.summary);
  return { operationId, summary, ...(row.taskIds && { taskIds: row.taskIds }), fingerprint: row.fingerprint };
}

export function replay(receipt: NonNullable<Awaited<ReturnType<typeof findReceipt>>>, fingerprint: Buffer) {
  if (!timingSafeEqual(receipt.fingerprint, fingerprint)) {
    throw invalidImport([{ path: "", message: "A operação já foi usada com outro arquivo." }]);
  }
  return { operationId: receipt.operationId, summary: receipt.summary, ...(receipt.taskIds && { taskIds: receipt.taskIds }) };
}

export async function getImportOperation({ db, tenantId }: ProductAccess, operationId: string) {
  const receipt = await withTenant(db, tenantId, (tx) => findReceipt(tx, operationId), readOnlySnapshot);
  if (!receipt) throw notFound();
  return { operationId, status: "completed" as const, summary: receipt.summary, ...(receipt.taskIds && { taskIds: receipt.taskIds }) };
}

type Restoration = {
  tenant: typeof tenants.$inferSelect; version: number; key: Buffer; destination: Workspace;
  document: PortableDocument; options: RestoreOptions; operationId: string; fingerprint: Buffer;
};

async function finish(
  tx: Transaction, { tenant, version, key, destination, document, options, operationId, fingerprint }: Restoration,
  ids: Map<string, string>,
) {
  if (options.preferences === "backup") {
    await writePreferences(tx, tenant.id, version, key, destination.preferenceRevision + 1, document.preferences);
  }
  const summary = countsFor(document);
  const taskIds = Object.fromEntries(ids);
  await tx.insert(importOperations).values({ tenantId: tenant.id, operationId, fingerprint, summary, taskIds });
  await advanceProductRevision(tx, tenant);
  return { operationId, summary, taskIds };
}

/** The backup takes the place of everything in the space. Comments, completions and attachments leave with their tasks. */
async function replaceWith(tx: Transaction, restoration: Restoration) {
  const { tenant, version, key, destination, document } = restoration;
  const tenantId = tenant.id;
  const data = remapForImport(document, destination.inboxId, destination.inboxRevision);
  const encode = productEncoder(tenantId, version, key);
  await tx.delete(tasks).where(eq(tasks.tenantId, tenantId));
  await tx.delete(sections).where(eq(sections.tenantId, tenantId));
  await tx.delete(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.isInbox, false)));
  await tx.delete(labels).where(eq(labels.tenantId, tenantId));
  await tx.delete(focusSessions).where(eq(focusSessions.tenantId, tenantId));
  const inbox = data.projects.find((project) => project.isInbox)!;
  await tx.update(projects).set(encode.project(inbox)).where(eq(projects.id, inbox.id));
  await insertProduct(tx, tenantId, encode, { ...data, projects: data.projects.filter((project) => !project.isInbox) });
  return finish(tx, restoration, data.taskIds);
}

/** The backup joins what is already in the space, which stays as it is. */
async function mergeWith(tx: Transaction, reader: ProductReader, restoration: Restoration) {
  const { tenant, version, key, destination, document } = restoration;
  const { inboxId } = destination;
  const [projectRows, labelRows, sectionRows, taskRows] = await Promise.all([
    tx.select().from(projects),
    tx.select().from(labels),
    tx.select().from(sections).where(eq(sections.projectId, inboxId)),
    tx.select().from(tasks).where(and(eq(tasks.projectId, inboxId), isNull(tasks.sectionId), isNull(tasks.parentId))),
  ]);
  const target = mergeTarget(inboxId,
    await Promise.all(projectRows.map((row) => readProjectRecord(reader, row))),
    await Promise.all(labelRows.map((row) => readLabelRecord(reader, row))),
    await Promise.all(sectionRows.map((row) => readSectionRecord(reader, row))),
    await Promise.all(taskRows.map((row) => readTaskRecord(reader, row))));
  const { taskIds, ...records } = mergeForImport(document, target, randomUUID, new Date().toISOString());
  const encode = productEncoder(tenant.id, version, key);
  for (const project of target.numbered) await tx.update(projects).set(encode.project(project)).where(eq(projects.id, project.id));
  await insertProduct(tx, tenant.id, encode, records);
  return finish(tx, restoration, taskIds);
}

export async function restoreDocument(
  { db, keys, tenantId }: ProductAccess, document: PortableDocument, options: RestoreOptions,
  operationId: string, fingerprint: Buffer,
) {
  // An already completed retry should not require any further key reservations.
  const state = await withTenant(db, tenantId, async (tx) => {
    const receipt = await findReceipt(tx, operationId);
    if (receipt) return { receipt };
    const [tenant] = await tx.select({ id: tenants.id }).from(tenants);
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(projects);
    return { provisioned: !!tenant, projects: count };
  }, readOnlySnapshot);
  if (state.receipt) return replay(state.receipt, fingerprint);
  const restoration = { document, options, operationId, fingerprint };

  // A merge may also number the current top-level projects.
  const writes = 1 + document.projects.length + document.sections.length + document.labels.length
    + document.tasks.length + document.occurrences.length + document.comments.length + document.focusSessions.length
    + state.projects;
  if (!state.provisioned) {
    // The initial workspace and the restoration share one commit.
    const initial = await bootstrapWorkspace(db, keys, tenantId, writes, (tx, tenant, key, inboxId) =>
      replaceWith(tx, { ...restoration, tenant, version: tenant.activeDekVersion, key,
        destination: { inboxId, inboxRevision: 1, preferenceRevision: 1 } }));
    if (initial) return initial.value;
  }

  return withDekWrite(db, keys, tenantId, writes, async (tx, version, dek, tenant) => {
    const receipt = await findReceipt(tx, operationId);
    if (receipt) return replay(receipt, fingerprint);
    return withProductReader(tx, keys, tenantId, async (reader) => {
      const destination = await inspectDestination(tx, reader);
      if (destination.kind === "unprovisioned") throw new Error("Entrada indisponível.");
      const current = { ...restoration, tenant, version, key: dek.key, destination };
      return destination.kind === "empty" || options.mode === "replace"
        ? replaceWith(tx, current) : mergeWith(tx, reader, current);
    }, { version, dek });
  });
}
