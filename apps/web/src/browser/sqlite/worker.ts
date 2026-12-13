import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { createSqliteProfile } from "@feito/core/sqlite/profile-store";
import { migrateSqlite } from "@feito/core/sqlite/storage";
import type { StorageRequest, StorageResponse, StorageValue } from "./protocol";
import { wasmDatabase } from "./wasm-database";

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
    await retryBusy(() => migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, sqliteMigrations));
    const storage = createSqliteProfile(wasmDatabase(db), sqliteQueries, location.origin);
    if (!await retryBusy(() => storage.summary())) await retryBusy(() => storage.initialize());
    return storage;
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
