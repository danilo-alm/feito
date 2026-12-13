import type { SQLiteBindValue, SQLiteDatabase } from "expo-sqlite";
import type { SqlBind, SqliteDatabase, SqlRow, SqlValue } from "@feito/core/sqlite/database";

const params = (bind: SqlBind | undefined): SQLiteBindValue[] =>
  (bind ?? []).map((value) => value === undefined ? null : typeof value === "bigint" ? Number(value) : value);

/** Gives the shared SQLite store its narrow view of an expo-sqlite database, through the synchronous API. */
export function expoDatabase(db: SQLiteDatabase): SqliteDatabase {
  return {
    exec(statement: string | { sql: string; bind?: SqlBind }) {
      if (typeof statement === "string") return db.execSync(statement);
      // The shared store splits multi-statement files before binding, so `bind` always targets one statement.
      if (!statement.bind?.length) return db.execSync(statement.sql);
      return db.runSync(statement.sql, params(statement.bind));
    },
    selectValue(sql, bind) {
      const row = db.getFirstSync<SqlRow>(sql, params(bind));
      return row ? Object.values(row)[0] as SqlValue : undefined;
    },
    selectObject: (sql, bind) => db.getFirstSync<SqlRow>(sql, params(bind)) ?? undefined,
    selectObjects: (sql, bind) => db.getAllSync<SqlRow>(sql, params(bind)),
    transaction(mode, run) {
      db.execSync(`BEGIN ${mode}`);
      try {
        const result = run();
        db.execSync("COMMIT");
        return result;
      } catch (error) {
        db.execSync("ROLLBACK");
        throw error;
      }
    },
    changes: () => Number(db.getFirstSync<{ count: number }>("SELECT changes() AS count")?.count ?? 0),
  };
}
