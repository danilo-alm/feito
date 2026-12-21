import "server-only";
import { and, eq, isNotNull, notExists, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client";
import {
  attachmentObjects, completedOccurrences, dekUsage, desktopJournal, desktopOperations, desktopPreferenceClocks, desktopTaskClocks,
  focusSessions, importOperations, labels, preferences, projects, projectShares, sections, taskAttachments, taskComments, taskLabels,
  tasks, tenantKeys, tenants,
} from "./schema";
import { advanceProductRevision, withTenant } from "./tenant";

// Rows before the ones they refer to.
const TABLES = [
  taskLabels, projectShares, completedOccurrences, taskComments, taskAttachments, focusSessions, tasks, sections, projects, labels,
  preferences, importOperations, desktopOperations, desktopTaskClocks, desktopPreferenceClocks, desktopJournal, dekUsage,
] as const;

/** Removes what is left of a deleted account once the storage holds none of its objects. */
export async function dropClosedTenant(tx: Transaction, tenantId: string) {
  const [closed] = await tx.select({ id: tenants.id }).from(tenants).where(and(
    eq(tenants.id, tenantId), isNotNull(tenants.closedAt),
    notExists(tx.select({ one: sql`1` }).from(attachmentObjects).where(eq(attachmentObjects.tenantId, tenantId))),
  ));
  if (!closed) return;
  // The tenant and its active key refer to each other, which the database checks at the commit.
  await tx.delete(tenantKeys).where(eq(tenantKeys.tenantId, tenantId));
  await tx.delete(tenants).where(eq(tenants.id, tenantId));
}

/**
 * Deletes everything the account stored, in one transaction and under its RLS. A trigger hands the
 * attachments to the storage cleanup, which removes the tenant after the last object. Safe to repeat.
 */
export function removeAccountData(db: Database, tenantId: string) {
  return withTenant(db, tenantId, async (tx) => {
    // A large account takes longer than a request normally may.
    await tx.execute(sql`set local statement_timeout = '120s'`);
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId)).for("update");
    if (!tenant) return;
    // Closes the open event channels and drops the cached reads.
    await advanceProductRevision(tx, tenant);
    for (const table of TABLES) await tx.delete(table).where(eq(table.tenantId, tenantId));
    await tx.update(tenants).set({ closedAt: sql`now()` }).where(eq(tenants.id, tenantId));
    await dropClosedTenant(tx, tenantId);
  });
}
