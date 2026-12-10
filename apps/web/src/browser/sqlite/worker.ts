import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { queueEntries } from "@feito/core/product/queue-entries";
import { ReplicaSyncError } from "@feito/core/product/replica";
import { accountReplica, type BrowserClaim, type BrowserReconcileResult, type BrowserReconcileUpdate } from "../storage";
import { createProfileStorage } from "./profile-storage";
import { createSqliteStorage, migrateSqlite, queryFiles } from "./storage";
import { createSqliteProduct } from "./product";
import { createDraftStorage } from "./drafts";
import type { StorageRequest, StorageResponse, StorageValue } from "./protocol";

declare const sqliteMigrations: string[];
declare const sqliteQueries: Record<string, string>;

async function retryBusy<T>(perform: () => T | Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await perform();
    } catch (error) {
      const code = (error as { resultCode?: number }).resultCode;
      if (code === undefined || (code & 255) !== 5 || attempt >= 7) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1) + Math.random() * 30));
    }
  }
}

async function removeLegacyOpfsDatabase() {
  try {
    const root = await navigator.storage?.getDirectory?.();
    if (!root) return;
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      await root.removeEntry(`feito-workspace.sqlite3${suffix}`).catch(() => {});
    }
  } catch {
    // Best-effort cleanup of the pre-scoped-writes OPFS database file.
  }
}

async function open() {
  const sqlite = await sqlite3InitModule();
  if (!globalThis.crossOriginIsolated || !sqlite.oo1.OpfsDb) throw new Error("SQLite OPFS is unavailable");
  const db = new sqlite.oo1.OpfsDb("/feito.sqlite3");
  void removeLegacyOpfsDatabase();
  try {
    db.exec("PRAGMA busy_timeout = 150; PRAGMA synchronous = FULL;");
    await retryBusy(() => migrateSqlite(db, sqlite.version.libVersionNumber, sqliteMigrations));
    const storage = createProfileStorage(db, sqliteQueries, location.origin);
    if (!await retryBusy(() => storage.summary())) await retryBusy(() => storage.initialize());
    const scoped = createSqliteStorage(db, Object.fromEntries(
      Object.entries(queryFiles).map(([key, file]) => [key, sqliteQueries[file]]),
    ) as Parameters<typeof createSqliteStorage>[1]);
    return {
      ...storage, product: createSqliteProduct(storage, scoped), draft: createDraftStorage(db, sqliteQueries),
      queue() {
        const record = storage.read();
        const replica = record && accountReplica(record);
        return replica ? queueEntries(replica) : [];
      },
      claim(epoch: string, done: readonly string[]): BrowserClaim | undefined {
        const before = storage.summary();
        if (!before) return undefined;
        const claim = before.spaceId ? scoped.claimOperation({ spaceId: before.spaceId, epoch }, done) : undefined;
        return { operation: claim?.operation, advanced: !!claim?.advanced, summary: storage.summary() ?? before };
      },
      async reconcile(epoch: string, update: BrowserReconcileUpdate): Promise<BrowserReconcileResult> {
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
  } catch (error) {
    db.close();
    throw error;
  }
}

let opening: ReturnType<typeof open> | undefined;
let serialized = Promise.resolve();
self.addEventListener("message", ({ data }: MessageEvent<StorageRequest>) => {
  serialized = serialized.then(async () => {
    const { id, action } = data;
    let response: StorageResponse;
    try {
      const storage = await (opening ??= open().catch((error: unknown) => {
        opening = undefined;
        throw error;
      }));
      const value = await retryBusy<StorageValue | undefined>(() => {
        switch (action) {
          case "read": return storage.read();
          case "summary": return storage.summary();
          case "queue": return storage.queue();
          case "claim": return storage.claim(data.epoch, data.done);
          case "reconcile": return storage.reconcile(data.epoch, data.update);
          case "commit": return storage.commit(data.generation, data.update);
          case "product": return storage.product(data.request);
          // Um rascunho que não existe é `null`, não uma seleção ausente.
          case "draft": return storage.draft(data.request);
        }
      });
      if (value === undefined) throw new Error("Missing SQLite workspace selection");
      response = { id, value };
    } catch {
      response = { id, error: "Não foi possível acessar o armazenamento SQLite do Feito." };
    }
    postMessage(response);
  });
});
