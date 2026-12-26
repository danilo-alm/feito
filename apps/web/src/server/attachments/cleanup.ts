import "server-only";
import { and, eq, lte, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { attachmentObjects } from "@/server/db/schema";
import { dropClosedTenant } from "@/server/db/account-removal";
import { withTenant } from "@/server/db/tenant";
import type { ObjectStore } from "./object-store";

/**
 * Claims the oldest due object. Claiming postpones the next attempt, so an interrupted cleanup is
 * retried later, and marks an expired upload so that it can no longer become an attachment.
 */
function claimObject(db: Database, tenantId: string) {
  return withTenant(db, tenantId, async (tx) => {
    // Two statements: as a subquery, the planner may run the locking select again and claim more rows.
    const [due] = await tx.select({ key: attachmentObjects.objectKey }).from(attachmentObjects)
      .where(lte(attachmentObjects.notBefore, sql`now()`))
      .orderBy(attachmentObjects.notBefore).limit(1).for("update", { skipLocked: true });
    if (!due) return undefined;
    await tx.update(attachmentObjects).set({
      attempts: sql`${attachmentObjects.attempts} + 1`,
      notBefore: sql`now() + least(interval '1 minute' * 2 ^ least(${attachmentObjects.attempts}, 10), interval '6 hours')`,
    }).where(eq(attachmentObjects.objectKey, due.key));
    return due.key;
  });
}

/** Removes the due objects of every account. Stops at the first storage failure and leaves the rest for the next run. */
export async function removeDueObjects(db: Database, store: ObjectStore) {
  let removed = 0;
  for (;;) {
    const { rows } = await db.execute<{ tenant_id: string }>(
      sql`select tenant_id from domain.attachment_cleanup_tenants() as due(tenant_id)`,
    );
    const before = removed;
    for (const { tenant_id: tenantId } of rows) {
      for (let key = await claimObject(db, tenantId); key; key = await claimObject(db, tenantId)) {
        await store.remove(key);
        await withTenant(db, tenantId, async (tx) => {
          await tx.delete(attachmentObjects)
            .where(and(eq(attachmentObjects.tenantId, tenantId), eq(attachmentObjects.objectKey, key!)));
          await dropClosedTenant(tx, tenantId);
        });
        removed++;
      }
    }
    // Another process may hold what is still listed.
    if (removed === before) return removed;
  }
}
