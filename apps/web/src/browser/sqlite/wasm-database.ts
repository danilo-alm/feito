import type { BindingSpec, Database } from "@sqlite.org/sqlite-wasm";
import type { SqlBind, SqliteDatabase, SqlRow, SqlValue } from "@feito/core/sqlite/database";

/** Gives the shared SQLite store its narrow view of a sqlite-wasm database. */
export function wasmDatabase(db: Database): SqliteDatabase {
  const bind = (values: SqlBind | undefined) => values as BindingSpec | undefined;
  return {
    exec: (statement: string | { sql: string; bind?: SqlBind }) => typeof statement === "string"
      ? db.exec(statement)
      : db.exec({ sql: statement.sql, bind: bind(statement.bind) }),
    selectValue: (sql, values) => db.selectValue(sql, bind(values)) as SqlValue | undefined,
    selectObject: (sql, values) => db.selectObject(sql, bind(values)) as SqlRow | undefined,
    selectObjects: (sql, values) => db.selectObjects(sql, bind(values)) as SqlRow[],
    transaction: (mode, run) => db.transaction(mode, () => run()),
    changes: () => db.changes(),
  };
}
