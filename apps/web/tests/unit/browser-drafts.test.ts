import { readdirSync, readFileSync } from "node:fs";
import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDraftStorage } from "@feito/core/sqlite/drafts";
import { createProfileStorage } from "@feito/core/sqlite/profile-storage";
import { migrateSqlite } from "@feito/core/sqlite/storage";
import { wasmDatabase } from "../../src/browser/sqlite/wasm-database";

const root = new URL("../../../../packages/core/sqlite/", import.meta.url);
const read = (folder: string) => Object.fromEntries(readdirSync(new URL(folder, root)).sort()
  .map((file) => [file, readFileSync(new URL(`${folder}/${file}`, root), "utf8")]));
const migrations = Object.values(read("migrations"));
const queries = read("queries");

describe("rascunhos de tarefa no SQLite do navegador", () => {
  let sqlite: Awaited<ReturnType<typeof sqlite3InitModule>>;
  let db: Database;
  let drafts: ReturnType<typeof createDraftStorage>;
  let profile: ReturnType<typeof createProfileStorage>;
  const ana = { spaceId: "account:ana", epoch: "epoch-ana" };

  beforeAll(async () => { sqlite = await sqlite3InitModule(); });
  beforeEach(() => {
    db = new sqlite.oo1.DB();
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    profile = createProfileStorage(wasmDatabase(db), queries, "https://feito.invalid");
    profile.initialize();
    expect(profile.commit(0, {
      selection: { epoch: ana.epoch, space: { kind: "account", user: { id: "ana", email: "ana@feito.invalid" } }, discoverSession: false },
    })).toBe(true);
    drafts = createDraftStorage(wasmDatabase(db), queries);
  });
  afterEach(() => db?.close());

  const write = (selection: typeof ana, context: string, title: string, savedAt = new Date().toISOString()) =>
    drafts({ kind: "write", ...selection, context, draft: { title, savedAt } });

  it("guarda, substitui e apaga o rascunho do espaço aberto", () => {
    write(ana, "edit:task", "Comprar pão", "2026-12-10T12:00:00.000Z");
    expect(drafts({ kind: "read", ...ana, context: "edit:task" })).toEqual({ title: "Comprar pão", savedAt: "2026-12-10T12:00:00.000Z" });
    write(ana, "edit:task", "Comprar pão integral", "2026-12-10T12:00:01.000Z");
    expect(drafts({ kind: "read", ...ana, context: "edit:task" })?.title).toBe("Comprar pão integral");
    drafts({ kind: "remove", ...ana, context: "edit:task" });
    expect(drafts({ kind: "read", ...ana, context: "edit:task" })).toBeNull();
  });

  it("não lê nem grava em nome de outra seleção ou de outro espaço", () => {
    write(ana, "edit:task", "Da Ana");
    expect(drafts({ kind: "read", ...ana, epoch: "outra", context: "edit:task" })).toBeNull();
    write({ ...ana, epoch: "outra" }, "edit:outra", "Perdido");
    write({ spaceId: "local", epoch: ana.epoch }, "edit:local", "Perdido");
    expect(db.selectValues("SELECT context FROM task_drafts")).toEqual(["edit:task"]);
  });

  it("esquece rascunhos antigos na próxima gravação", () => {
    write(ana, "velho", "Antigo", "2020-01-01T00:00:00.000Z");
    write(ana, "novo", "Recente");
    expect(db.selectValues("SELECT context FROM task_drafts")).toEqual(["novo"]);
  });

  it("apaga os rascunhos da conta no logout", () => {
    write(ana, "create:inbox", "Ideia");
    expect(profile.commit(1, {
      selection: { epoch: "depois", space: { kind: "none" }, discoverSession: false },
      deleteAccount: "ana",
    })).toBe(true);
    expect(db.selectValue("SELECT count(*) FROM task_drafts")).toBe(0);
  });
});
