import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { connectDatabase, type Transaction } from "@/server/db/client";

// The guard that precedes the removal of the first-revision AAD binding.
const guard = readFileSync(new URL("../../drizzle/0001_drop_legacy_aad.sql", import.meta.url), "utf8")
  .split("--> statement-breakpoint")[0];
const payloadTables = ["preferences", "projects", "sections", "tasks", "labels", "completed_occurrences",
  "task_comments", "task_attachments", "focus_sessions"];

class Rollback extends Error {}

/**
 * The test alters shared tables while other files query them, and taking those locks one by one
 * can deadlock with a concurrent request. It takes every lock up front and gives up before the
 * server's deadlock check (1 s) can pick the concurrent request, then tries again.
 */
const lockedTables = ["tenants", "tenant_keys", ...payloadTables].map((table) => `domain.${table}`).join(", ");
const lockConflict = (error: unknown) => {
  const code = (error as { cause?: { code?: string } }).cause?.code;
  return code === "55P03" || code === "40P01";
};
async function withLockedTables(run: () => Promise<void>) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= 20 || !lockConflict(error)) throw error;
    }
  }
}
const lockAll = (tx: Transaction) => tx.execute(sql.raw(`
  SET LOCAL lock_timeout = '500ms';
  LOCK TABLE ${lockedTables} IN ACCESS EXCLUSIVE MODE;
`));

const guarded = new Set(["tenant_keys", ...payloadTables]);
const forced = (tx: Transaction) => tx.execute<{ relname: string }>(sql`
  SELECT relname FROM pg_class WHERE relnamespace = 'domain'::regnamespace AND relforcerowsecurity ORDER BY relname`)
  .then(({ rows }) => rows.map(({ relname }) => relname).filter((name) => guarded.has(name)));

/** Runs SQL as the table owner, which forced RLS would otherwise hide every row from. */
const unforced = (tx: Transaction, tables: string[], statements: string) => tx.execute(sql.raw(`
  ${tables.map((table) => `ALTER TABLE domain.${table} NO FORCE ROW LEVEL SECURITY;`).join("\n")}
  ${statements}
  ${tables.map((table) => `ALTER TABLE domain.${table} FORCE ROW LEVEL SECURITY;`).join("\n")}
`));

describe("migração 0001_drop_legacy_aad", () => {
  it("recusa a atualização enquanto houver chave ou payload com AAD v1 e preserva o RLS forçado", async () => {
    const migrator = connectDatabase("MIGRATION_DATABASE_URL", 1);
    const tenant = randomUUID();
    const bytes = (length: number) => `'\\x${"00".repeat(length)}'::bytea`;
    const refused = (tx: Transaction, statements: { table: string; sql: string }) =>
      tx.transaction(async (inner) => {
        await unforced(inner, [statements.table], statements.sql);
        await inner.execute(sql.raw(guard));
      });
    try {
      await withLockedTables(() => migrator.db.transaction(async (tx) => {
        await lockAll(tx);
        // The column exists only before the migration runs.
        await tx.execute(sql.raw("ALTER TABLE domain.tenant_keys ADD COLUMN aad_version integer NOT NULL DEFAULT 2"));
        const before = await forced(tx);
        expect(before).toHaveLength(guarded.size);
        await unforced(tx, ["tenants", "tenant_keys", "preferences"], `
          INSERT INTO domain.tenants (id) VALUES ('${tenant}');
          INSERT INTO domain.tenant_keys (tenant_id, version, kek_version, nonce, tag, ciphertext)
            VALUES ('${tenant}', 1, 1, ${bytes(12)}, ${bytes(16)}, ${bytes(32)});
          INSERT INTO domain.preferences (tenant_id, dek_version, payload_version, revision, nonce, tag, ciphertext)
            VALUES ('${tenant}', 1, 2, 1, ${bytes(12)}, ${bytes(16)}, ${bytes(1)});
          -- Checks the deferred key now, so the tables can be altered again.
          SET CONSTRAINTS ALL IMMEDIATE;
        `);

        await tx.execute(sql.raw(guard));
        expect(await forced(tx)).toEqual(before);

        await expect(refused(tx, {
          table: "tenant_keys", sql: `UPDATE domain.tenant_keys SET aad_version = 1 WHERE tenant_id = '${tenant}';`,
        })).rejects.toMatchObject({ cause: { message: expect.stringContaining("Chaves com AAD v1") } });
        await expect(refused(tx, {
          table: "preferences", sql: `UPDATE domain.preferences SET payload_version = 1 WHERE tenant_id = '${tenant}';`,
        })).rejects.toMatchObject({ cause: { message: expect.stringContaining("domain.preferences") } });

        await tx.execute(sql.raw(guard));
        expect(await forced(tx)).toEqual(before);
        throw new Rollback();
      }).catch((error: unknown) => {
        if (!(error instanceof Rollback)) throw error;
      }));
    } finally {
      await migrator.close();
    }
  });
});
