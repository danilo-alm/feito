/** A value SQLite stores or returns. */
export type SqlValue = string | number | bigint | Uint8Array | null;
export type SqlRow = Record<string, SqlValue>;
export type SqlBind = readonly (SqlValue | boolean | undefined)[];

/**
 * The synchronous SQLite surface the shared store uses. The browser passes the sqlite-wasm `Database` and the
 * mobile app adapts expo-sqlite. `exec` with `bind` binds the first statement of the script.
 */
export interface SqliteDatabase {
  exec(sql: string): unknown;
  exec(statement: { sql: string; bind?: SqlBind }): unknown;
  selectValue(sql: string, bind?: SqlBind): SqlValue | undefined;
  selectObject(sql: string, bind?: SqlBind): SqlRow | undefined;
  selectObjects(sql: string, bind?: SqlBind): SqlRow[];
  transaction<T>(mode: "DEFERRED" | "IMMEDIATE", run: () => T): T;
  changes(): number | bigint;
}
