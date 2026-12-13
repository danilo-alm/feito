const migrationFiles = require.context("../../../packages/core/sqlite/migrations", false, /\.sql$/);
const queryFiles = require.context("../../../packages/core/sqlite/queries", false, /\.sql$/);

const name = (key: string) => key.slice(key.lastIndexOf("/") + 1);

/** Migration scripts in apply order. */
export const sqliteMigrations: string[] = [...new Set(migrationFiles.keys())]
  .sort((a, b) => name(a).localeCompare(name(b)))
  .map((key) => migrationFiles(key) as string);

/** Query texts keyed by file name, as the browser build provides them. */
export const sqliteQueries: Record<string, string> = Object.fromEntries(
  queryFiles.keys().map((key) => [name(key), queryFiles(key) as string]),
);
