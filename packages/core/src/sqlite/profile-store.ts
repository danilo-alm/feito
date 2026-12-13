import { queueEntries } from "../product/queue-entries";
import { ReplicaSyncError } from "../product/replica";
import type { SqliteDatabase } from "./database";
import { createDraftStorage } from "./drafts";
import { accountReplica, type ProfileClaim, type ProfileReconcileResult, type ProfileReconcileUpdate } from "./profile";
import { createProfileStorage } from "./profile-storage";
import { createSqliteProduct } from "./product";
import { createSqliteStorage, queryFiles } from "./storage";

/**
 * Assembles the profile store over an already migrated database: selection and spaces, the scoped product
 * executor, the account queue and task drafts. The browser worker and the mobile app run the same store.
 * `queries` holds the files of packages/core/sqlite/queries keyed by file name; `origin` is the server the
 * account spaces belong to.
 */
export function createSqliteProfile(db: SqliteDatabase, queries: Record<string, string>, origin: string | (() => string)) {
  const storage = createProfileStorage(db, queries, origin);
  const scoped = createSqliteStorage(db, Object.fromEntries(
    Object.entries(queryFiles).map(([key, file]) => [key, queries[file]]),
  ) as Parameters<typeof createSqliteStorage>[1]);
  return {
    ...storage,
    product: createSqliteProduct(storage, scoped),
    draft: createDraftStorage(db, queries),
    queue() {
      const record = storage.read();
      const replica = record && accountReplica(record);
      return replica ? queueEntries(replica) : [];
    },
    claim(epoch: string, done: readonly string[]): ProfileClaim | undefined {
      const before = storage.summary();
      if (!before) return undefined;
      const claim = before.spaceId ? scoped.claimOperation({ spaceId: before.spaceId, epoch }, done) : undefined;
      return { operation: claim?.operation, advanced: !!claim?.advanced, summary: storage.summary() ?? before };
    },
    async reconcile(epoch: string, update: ProfileReconcileUpdate): Promise<ProfileReconcileResult> {
      const before = storage.summary();
      if (!before?.spaceId || before.selection.epoch !== epoch || before.selection.space.kind !== "account") {
        return { conflict: true };
      }
      try {
        const outcome = await scoped.reconcileReplica({ spaceId: before.spaceId, epoch }, update);
        if (outcome === "conflict") return { conflict: true };
        return { applied: outcome.applied, summary: storage.summary() ?? before };
      } catch (error) {
        if (error instanceof ReplicaSyncError) {
          return {
            syncError: {
              state: error.state, message: error.message,
              blocked: error.blocked, identityChanged: error.identityChanged,
            },
          };
        }
        throw error;
      }
    },
  };
}
