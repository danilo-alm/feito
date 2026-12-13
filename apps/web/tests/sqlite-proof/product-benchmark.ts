import type { BindingSpec, Database } from "@sqlite.org/sqlite-wasm";
import type { ProfileProductRequest } from "@feito/core/sqlite/profile";
import { createProfileStorage } from "@feito/core/sqlite/profile-storage";
import { createSqliteProduct } from "@feito/core/sqlite/product";
import { createSqliteStorage, queryFiles } from "@feito/core/sqlite/storage";
import { benchmarkReplica, benchmarkUser, benchmarkWorkspace, type Mode } from "./product-scenarios";
import { wasmDatabase } from "../../src/browser/sqlite/wasm-database";

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;

export function prepareProductBenchmark(db: Database, queries: Record<string, string>, size: number, mode: Mode) {
  const sqliteJson: string[] = [];
  let measuring = false;
  const observedDb = new Proxy(db, {
    get(target, key) {
      if (key === "selectValue") return (sql: string, bind?: BindingSpec) => {
        const value = target.selectValue(sql, bind);
        if (measuring && sql === queries["read-layer.sql"] && typeof value === "string") {
          sqliteJson.push(value);
        }
        return value;
      };
      if (key === "exec") return (statement: string | { sql: string; bind: string[] }) => {
        if (measuring && typeof statement === "object" && statement.bind?.length >= 3 && typeof statement.bind[2] === "string") {
          sqliteJson.push(statement.bind[2]);
        }
        return Reflect.apply(target.exec, target, [statement]);
      };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const scopedQueries = Object.fromEntries(
    Object.entries(queryFiles).map(([key, file]) => [key, queries[file]]),
  ) as Parameters<typeof createSqliteStorage>[1];
  const storage = createProfileStorage(wasmDatabase(observedDb), queries, location.origin);
  const execute = createSqliteProduct(storage, createSqliteStorage(wasmDatabase(observedDb), scopedQueries));
  const workspace = benchmarkWorkspace(size);
  const spaceId = mode === "local" ? "local" : "account:" + benchmarkUser.id;
  if (mode === "queued") {
    // Each queued scenario starts with the same working and confirmed state and an empty queue.
    db.exec("DELETE FROM selection; DELETE FROM spaces");
  }
  storage.initialize();
  const epoch = "product-benchmark";
  const selection = { epoch, discoverSession: false, space: mode === "local"
    ? { kind: "local" as const } : { kind: "account" as const, user: benchmarkUser } };
  if (!storage.commit(0, { selection, data: mode === "local" ? { workspace } : benchmarkReplica(workspace) })) {
    throw new Error("Could not import the benchmark workspace");
  }
  const taskRows = db.selectValue("SELECT count(*) FROM tasks WHERE space_id = ?", [spaceId]);
  if (taskRows !== size * (mode === "local" ? 1 : 2)) throw new Error(`Unexpected task count: ${taskRows}`);

  const totalChanges = () => Number(db.selectValue("SELECT total_changes()"));
  return async (request: ProfileProductRequest) => {
    const before = totalChanges();
    sqliteJson.length = 0;
    measuring = true;
    const start = performance.now();
    const value = await execute(request);
    const ms = performance.now() - start;
    measuring = false;
    return {
      value, ms, sqliteRows: totalChanges() - before,
      sqliteJsonBytes: sqliteJson.reduce((total, json) => total + bytes(json), 0),
    };
  };
}
