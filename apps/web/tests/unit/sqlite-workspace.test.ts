import { readFileSync } from "node:fs";
import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createProfileStorage } from "@feito/core/sqlite/profile-storage";
import { createSqliteProduct } from "@feito/core/sqlite/product";
import { createSqliteStorage, migrateSqlite, queryFiles } from "@feito/core/sqlite/storage";
import { handleLocal, newWorkspace } from "@feito/core/product/local-executor";
import type { Replica } from "@feito/core/product/replica";
import type { SQLiteChangesCommit } from "@feito/core/product/sqlite-batches";
import { DARK_THEMES, LIGHT_THEMES, type SearchResult } from "@feito/core/types";
import { wasmDatabase } from "../../src/browser/sqlite/wasm-database";

const common = new URL("../../../../packages/core/sqlite/", import.meta.url);
const readSql = (file: string) => readFileSync(new URL(file, common), "utf8");
const migrations = [
  readSql("migrations/001-schema.sql"),
  readSql("migrations/002-postponements.sql"),
  readSql("migrations/003-time-format.sql"),
  readSql("migrations/004-profile.sql"),
  readSql("migrations/005-attachment-counts.sql"),
  readSql("migrations/006-deadline.sql"),
  readSql("migrations/007-task-drafts.sql"),
  readSql("migrations/008-duration.sql"),
];
const fixture = readFileSync(new URL("../../../../scripts/sqlite-proof/relational-fixture.sql", import.meta.url), "utf8");
const queries = Object.fromEntries(
  Object.entries(queryFiles).map(([key, file]) => [key, readSql("queries/" + file)]),
) as Parameters<typeof createSqliteStorage>[1];
const editOperation = {
  id: "op", method: "PATCH", path: "/tasks/task", authoredAt: "2026-11-22T00:00:00Z",
  body: { title: "Updated title", revision: 1 },
};
const edit: SQLiteChangesCommit = {
  selection: { spaceId: "remote", epoch: "epoch", generation: 12 },
  changes: {
    product: {
      projects: { upsert: [], remove: [] }, sections: { upsert: [], remove: [] },
      labels: { upsert: [], remove: [] }, taskLabels: { upsert: [], remove: [] }, occurrences: {},
      tasks: {
        upsert: [{
          id: "task", projectId: "project", sectionId: null, parentId: null, occurrenceId: null, revision: 2,
          data: { title: "Updated title", description: "", priority: 4, position: 0, createdAt: "2026-11-22T00:00:00Z", completedAt: null, dueDate: null, dueTime: null, durationMinutes: null, deadline: null, recurrenceRule: null },
        }],
        remove: [],
      },
    },
  },
  queue: { kind: "append", operation: editOperation },
};

describe("shared offline SQLite workspace", () => {
  let sqlite: Awaited<ReturnType<typeof sqlite3InitModule>>;
  let db: Database;
  let store: ReturnType<typeof createSqliteStorage>;

  beforeAll(async () => { sqlite = await sqlite3InitModule(); });
  beforeEach(() => {
    db = new sqlite.oo1.DB();
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    db.exec(fixture);
    store = createSqliteStorage(wasmDatabase(db), queries);
  });
  afterEach(() => db?.close());

  it("pages search directly in SQLite without ever reading the full workspace layer", async () => {
    const profileQueries = {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    };
    const profile = createProfileStorage(wasmDatabase(db), profileQueries, "https://feito.invalid");
    const execute = createSqliteProduct(profile, store);
    const epoch = "search-test";
    const selection = { epoch, space: { kind: "local" as const }, discoverSession: false };
    let workspace = newWorkspace();
    const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
    for (const id of ids) {
      const created = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { id, title: "Comprar café" } });
      expect(created.status).toBe(201);
      workspace = created.workspace;
    }
    expect(profile.commit(12, { selection, data: { workspace } })).toBe(true);
    const select = vi.spyOn(db, "selectValue");
    const reads = () => select.mock.calls.filter(([sql]) => sql === profileQueries["read-layer.sql"]).length;
    const search = async (cursor?: string) => {
      const response = await execute({
        epoch, method: "POST", path: "/search", read: true, authoredAt: "2026-11-28T12:00:00Z", taskChanges: false,
        body: { text: "cafe", limit: 1, cursor },
      });
      expect(response.status).toBe(200);
      return response.body as SearchResult;
    };
    const first = await search();
    expect(first.results.map(({ id }) => id)).toEqual([ids[0]]);
    expect(first.nextCursor).toBeTruthy();
    const second = await search(first.nextCursor!);
    expect(second.results.map(({ id }) => id)).toEqual([ids[1]]);
    expect(second.nextCursor).toBeTruthy();
    expect(reads()).toBe(0);

    const third = workspace.tasks.find(({ id }) => id === ids[2])!;
    const changed = await handleLocal(workspace, {
      method: "PATCH", path: `/tasks/${third.id}`, body: { revision: third.revision, title: "Comprar chá" },
    });
    expect(changed.status).toBe(200);
    const otherTab = createProfileStorage(wasmDatabase(db), profileQueries, "https://feito.invalid");
    expect(otherTab.commit(13, { data: { workspace: changed.workspace } })).toBe(true);
    expect(await search(second.nextCursor!)).toMatchObject({ results: [], nextCursor: null });
    expect(reads()).toBe(0);
  });

  it("applies the version transactionally and rejects unknown storage without overwriting it", () => {
    expect(db.selectValue("PRAGMA user_version")).toBe(migrations.length);
    expect(db.selectValue("SELECT count(*) FROM sqlite_schema WHERE type IN ('view', 'trigger')")).toBe(0);
    expect(db.selectValue("PRAGMA foreign_keys")).toBe(1);
    expect(db.selectValue("PRAGMA secure_delete")).toBe(1);
    expect(() => migrateSqlite(wasmDatabase(db), 3_037_000, migrations)).toThrow(/3.38/);
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const second = new sqlite.oo1.DB();
    try {
      expect(() => migrateSqlite(wasmDatabase(second), sqlite.version.libVersionNumber, ["CREATE TABLE marker (id); INVALID;"])).toThrow();
      expect(second.selectValue("SELECT 1 FROM sqlite_schema")).toBeUndefined();
      second.exec(`PRAGMA user_version = ${migrations.length + 1}; CREATE TABLE marker (id);`);
      expect(() => migrateSqlite(wasmDatabase(second), sqlite.version.libVersionNumber, migrations)).toThrow(/Unsupported/);
      expect(second.selectValue("SELECT name FROM sqlite_schema")).toBe("marker");
      expect(second.selectValue("PRAGMA user_version")).toBe(migrations.length + 1);
    } finally {
      second.close();
    }
  });

  it("validates accent colors in preferences", () => {
    for (const accent of ["violet", "cyan", "graphite", "#123abc"]) {
      db.exec({ sql: "UPDATE preferences SET accent = ? WHERE space_id = 'remote' AND layer = 'working'", bind: [accent] });
      const layer = JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["remote", "working"])));
      expect(layer.preferences.accent).toBe(accent);
    }
    expect(() => db.exec("UPDATE preferences SET accent = '#123abz'")).toThrow();
  });

  it("keeps working reads in scope and uses project, detail and parent indexes", () => {
    expect(store.readTask(edit.selection, "task")).toMatchObject({ title: "Original task", revision: 1 });
    expect(store.readProjectTasks(edit.selection, "project")).toHaveLength(1);
    expect(store.readProjectTasks({ ...edit.selection, spaceId: "other" }, "project")).toBeUndefined();
    for (const [sql, key, plan] of [
      [queries.task, "task", "PRIMARY KEY"],
      [queries.projectTasks, "project", "tasks_by_project"],
      [queries.children, "task", "tasks_by_parent"],
    ]) {
      expect(db.selectObjects("EXPLAIN QUERY PLAN " + sql, ["remote", "working", key])
        .some(({ detail }) => String(detail).includes(plan))).toBe(true);
    }
  });

  it("resets a touched project in working without dropping its sections and tasks", () => {
    db.exec(`
      INSERT INTO sections (space_id, layer, id, project_id, revision, name, description, position)
      SELECT space_id, layer, 'section', 'project', 1, 'Compras', '', 1 FROM preferences WHERE space_id = 'remote';
      UPDATE projects SET revision = 2, view = '{"layout":"board","sortMode":"manual","showCompleted":false}'
      WHERE space_id = 'remote' AND layer = 'confirmed';
    `);
    const children = () => db.selectValues(`
      SELECT id FROM sections WHERE space_id = 'remote' AND layer = 'working'
      UNION ALL SELECT id FROM tasks WHERE space_id = 'remote' AND layer = 'working'`);
    expect(children()).toEqual(["section", "task"]);

    for (const statement of queries.copyTouched.split(/;\s*(?:\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      db.exec({ sql: statement, bind: ["remote", JSON.stringify({ projects: ["project"] })] });
    }

    expect(db.selectValue("SELECT view ->> '$.layout' FROM projects WHERE space_id = 'remote' AND layer = 'working'"))
      .toBe("board");
    expect(children()).toEqual(["section", "task"]);
  });

  it("carries the attachment counts of the server from the confirmed layer to the task detail", async () => {
    const run = (sql: string, bind: unknown[]) => {
      for (const statement of sql.split(/;\s*(?:\n|$)/).map((part) => part.trim()).filter(Boolean)) {
        db.exec({ sql: statement, bind: bind as string[] });
      }
    };
    const receive = (counts: [string, number][]) => {
      run(readSql("queries/apply-snapshot.sql"), ["remote", "confirmed", JSON.stringify({ attachmentCounts: counts })]);
      run(queries.copyTouched, ["remote", JSON.stringify({ attachmentCounts: counts.map(([id]) => id) })]);
    };
    // The fixture IDs are not UUIDs, so the context the task detail reads stands for it.
    const detail = async () => {
      const context = JSON.parse(String(db.selectValue(queries.taskContext, ["remote", "working", "task"])));
      return { attachmentCount: new Map(context.attachmentCounts).get("task") ?? 0 };
    };

    expect(await detail()).toMatchObject({ attachmentCount: 0 });
    receive([["task", 2], ["missing", 1]]);
    expect(db.selectObjects("SELECT layer, task_id, total FROM task_attachment_counts ORDER BY layer"))
      .toEqual([{ layer: "confirmed", task_id: "task", total: 2 }, { layer: "working", task_id: "task", total: 2 }]);
    expect(await detail()).toMatchObject({ attachmentCount: 2 });

    // Copying the task again from the confirmed layer keeps its count.
    run(queries.copyTouched, ["remote", JSON.stringify({ tasks: ["task"] })]);
    expect(await detail()).toMatchObject({ attachmentCount: 2 });

    receive([["task", 0]]);
    expect(db.selectValue("SELECT count(*) FROM task_attachment_counts")).toBe(0);
  });

  it("keeps postponements and lists the postponed tasks", () => {
    const postponements = [
      { from: "2026-11-22", to: "2026-11-23", at: "2026-11-22T10:00:00Z" },
      { from: "2026-11-23", to: "2026-11-25", at: "2026-11-23T10:00:00Z" },
    ];
    const [task] = edit.changes.product!.tasks.upsert;
    const postponed: SQLiteChangesCommit = { ...edit, changes: { product: { ...edit.changes.product!, tasks: {
      upsert: [{ ...task, data: { ...task.data, dueDate: "2026-11-25", postponements } }], remove: [],
    } } } };
    expect(store.commitChanges(postponed)).toEqual({ generation: 13 });

    const view = (mode: string) => JSON.parse(String(db.selectValue(queries.readTaskView, [
      "remote", "working", JSON.stringify({ mode, checkProjectId: null, checkLabelId: null }),
    ]))) as { candidateIds: string[]; tasks: { id: string; data: { postponements?: unknown } }[] };
    expect(view("postponed").candidateIds).toEqual(["task"]);
    expect(view("postponed").tasks[0].data.postponements).toEqual(postponements);
    expect(JSON.parse(String(db.selectValue(queries.readTaskView, [
      "remote", "confirmed", JSON.stringify({ mode: "postponed", checkProjectId: null, checkLabelId: null }),
    ]))).candidateIds).toEqual([]);
    const layer = JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["remote", "working"]))) as {
      tasks: { data: Record<string, unknown> }[];
    };
    expect(layer.tasks[0].data.postponements).toEqual(postponements);
    expect(Object.keys(JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["remote", "confirmed"]))).tasks[0].data))
      .not.toContain("postponements");
  });

  it("rolls back task, generation and queue when an operation cannot be persisted", () => {
    db.exec("CREATE TEMP TRIGGER fail_queue BEFORE INSERT ON pending_operations BEGIN SELECT RAISE(ABORT, 'forced'); END");
    expect(() => store.commitChanges(edit)).toThrow(/forced/);
    expect(store.readTask(edit.selection, "task")).toMatchObject({ title: "Original task", revision: 1 });
    expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);
    expect(db.selectValue("SELECT next_sequence FROM replica_state WHERE space_id = 'remote'")).toBe(1);
  });

  it("commits one working task and operation and handles a retry with the same ID", () => {
    expect(store.commitChanges(edit)).toEqual({ generation: 13 });
    expect(store.commitChanges(edit)).toBe("duplicate");
    expect(() => store.commitChanges({ ...edit, queue: { kind: "append", operation: { ...editOperation, path: "/tasks/another" } } })).toThrow(/ID reused/);
    expect(db.selectValues("SELECT title FROM tasks ORDER BY space_id, layer"))
      .toEqual(["Original task", "Original task", "Updated title"]);
    expect(db.selectObjects("SELECT id, sequence FROM pending_operations")).toEqual([{ id: "op", sequence: 1 }]);
    expect(db.selectValue("SELECT next_sequence FROM replica_state WHERE space_id = 'remote'")).toBe(2);
    expect(db.selectValue("SELECT cursor FROM replica_state WHERE space_id = 'remote'")).toBe(500);
  });

  it("rejects stale selection after logout and preserves other spaces", () => {
    expect(store.commitChanges(edit)).toEqual({ generation: 13 });
    db.transaction(() => db.exec(`
      UPDATE selection SET generation = 14, epoch = 'signed-out', space_id = NULL, current_server_id = NULL,
          revoke_session = 'account';
      DELETE FROM spaces WHERE id = 'remote';
    `));
    expect(store.commitChanges(edit)).toBe("conflict");
    expect(db.selectValue("SELECT count(*) FROM task_labels")).toBe(0);
    expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);
    expect(db.selectValue("SELECT count(*) FROM import_receipts")).toBe(0);
    expect(db.selectValue("SELECT title FROM tasks WHERE space_id = 'other'")).toBe("Original task");
  });

  it("rejects a late edit after a task is deleted", async () => {
    db.exec("DELETE FROM tasks WHERE space_id = 'remote' AND layer = 'working'");
    const result = await store.executeMutation(edit.selection, {
      id: "op", method: "PATCH", path: "/tasks/task", authoredAt: "2026-11-22T00:00:00Z",
      body: { title: "Updated title", revision: 1 },
    });
    expect(result).toMatchObject({ status: 404 });
    expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);
  });
});

it("converts working and confirmed layers, pending operations and receipts in one transaction", async () => {
  const { newWorkspace } = await import("@feito/core/product/local-workspace");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createSqliteStorage(wasmDatabase(db), queries);
    const workspace = newWorkspace();
    const projectId = workspace.projects[0].id;
    const task = {
      projectId, id: "task", revision: 7, sectionId: null, parentId: null, occurrenceId: "next",
      data: {
        title: "Recurring task", description: "Details", priority: 3 as const, position: 4,
        createdAt: "2026-01-01T00:00:00Z", completedAt: null, dueDate: "2026-11-23", dueTime: "09:00", durationMinutes: null, deadline: "2026-11-25",
        recurrenceRule: { frequency: "daily" as const, anchorDate: "2026-11-22", nominalDate: "2026-11-23", time: "09:00" },
      },
    };
    workspace.tasks = [task];
    workspace.labels = [{ id: "first", revision: 1, data: { name: "First" } }, { id: "second", revision: 1, data: { name: "Second" } }];
    workspace.taskLabels = [[task.id, ["second", "first"]]];
    workspace.occurrences = [{
      taskId: task.id, occurrenceId: "prior", data: {
        nominalDate: "2026-11-22", dueDate: "2026-11-22", dueTime: "09:00",
        completedAt: "2026-11-22T12:00:00Z", nextOccurrenceId: "next",
      },
    }];

    const receipt = {
      binding: "backup:synthetic",
      result: { operationId: "import", summary: { projects: 1, archivedProjects: 0, sections: 0, tasks: 1, completedTasks: 0, labels: 2, occurrences: 1 }, taskIds: {} },
    };
    const source = {
      selection: { generation: 100, epoch: "epoch", spaceId: "account:one", discoverSession: false, revokeSession: "signed-out" },
      local: { id: "local", workspace, imports: { import: receipt } },
      remotes: [
        {
          id: "account:one", origin: "https://synthetic.invalid", user: { id: "one", email: "one@example.invalid" },
          cursor: 777, confirmed: { ...workspace, tasks: [{ ...task, revision: 6 }] }, working: workspace,
          pending: [{ ...editOperation, generatedIds: ["stable-id"] }, { ...editOperation, id: "next" }],
        },
        {
          id: "account:two", origin: "https://synthetic.invalid", user: { id: "two", email: "two@example.invalid" },
          cursor: 778, confirmed: workspace, working: workspace,
          pending: [{ ...editOperation, id: "other" }],
        },
      ],
    };
    const wrong = structuredClone(source);
    wrong.remotes[0].working.taskLabels = [["task", ["missing"]]];
    expect(() => store.importProfile(wrong)).toThrow();
    expect(db.selectValue("SELECT count(*) FROM spaces")).toBe(0);
    expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);

    store.importProfile(source);
    expect(() => store.importProfile(source)).toThrow(/already contains/);
    expect(store.readTask(source.selection, "task")).toMatchObject({
      id: "task", revision: 7, title: "Recurring task", due_date: "2026-11-23", due_time: "09:00", occurrence_id: "next",
    });
    expect(db.selectValue("SELECT revision FROM tasks WHERE space_id = 'account:one' AND layer = 'confirmed'")).toBe(6);
    expect(db.selectValues("SELECT label_id FROM task_labels WHERE space_id = 'local' ORDER BY position")).toEqual(["second", "first"]);
    expect(db.selectValue("SELECT completed_at FROM completed_occurrences WHERE space_id = 'local'")).toBe("2026-11-22T12:00:00Z");
    expect(db.selectValues("SELECT id FROM pending_operations ORDER BY space_id, sequence")).toEqual(["op", "next", "other"]);
    expect(db.selectValue("SELECT generated_ids FROM pending_operations WHERE id = 'op'")).toBe('["stable-id"]');
    expect(db.selectValue("SELECT binding FROM import_receipts")).toBe(receipt.binding);
    expect(JSON.parse(String(db.selectValue("SELECT result FROM import_receipts")))).toEqual(receipt.result);
    expect(db.selectValue("SELECT revoke_session FROM selection")).toBe("signed-out");
    expect(db.selectObjects("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    db.close();
  }
});

it("uses the same task detail, validation and optimistic changes as the complete workspace executor", async () => {
  const { handleLocal, newWorkspace } = await import("@feito/core/product/local-executor");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createSqliteStorage(wasmDatabase(db), queries);
    let workspace = newWorkspace();
    const created = await handleLocal(workspace, { method: "POST", path: "/tasks", body: { title: "Root task" } });
    workspace = created.workspace;
    const taskId = workspace.tasks[0].id;
    for (const name of ["Child", "Grandchild", "Unrelated"]) {
      const parentId = name === "Child" ? taskId : name === "Grandchild" ? workspace.tasks.at(-1)?.id : undefined;
      workspace = (await handleLocal(workspace, {
        method: "POST", path: "/tasks", body: { title: name, parentId },
      })).workspace;
    }
    const selection = { generation: 12, epoch: "epoch", spaceId: "account:one", discoverSession: false };
    store.importProfile({
      selection,
      remotes: [{
        id: selection.spaceId, origin: "https://synthetic.invalid", user: { id: "one", email: "one@example.invalid" },
        cursor: 44, confirmed: workspace, working: workspace, pending: [],
      }],
    });
    const request = { method: "GET", path: "/tasks/" + taskId };
    const detail = await handleLocal(workspace, request);
    expect(await store.taskDetail(selection, taskId)).toEqual({ status: detail.status, body: detail.body });

    const projectId = workspace.projects[0].id;
    const path = "/projects/" + projectId + "?includeCompleted=true";
    const project = await handleLocal(workspace, { method: "GET", path });
    expect(await store.projectDetail(selection, projectId, path)).toEqual({ status: project.status, body: project.body });

    const input = {
      id: "operation", authoredAt: "2026-11-22T00:00:00Z", taskChanges: true,
      body: { revision: workspace.tasks[0].revision, title: " Renamed root " },
    };
    const expected = await handleLocal(workspace, { ...request, ...input, method: "PATCH", revision: selection.generation });
    expect(await store.executeMutation(selection, { ...request, ...input, method: "PATCH" }))
      .toEqual({ status: expected.status, body: expected.body });
    expect(store.readQueue({ ...selection, generation: 13 })).toMatchObject([{ id: input.id, body: JSON.stringify(input.body) }]);
  } finally {
    db.close();
  }
});

it("merges into the unsent operation in the transaction that writes the product, and never into a sent one", async () => {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, "https://synthetic.invalid");
    store.initialize();
    const scoped = createSqliteStorage(wasmDatabase(db), queries);
    const execute = createSqliteProduct(store, scoped);
    const user = { id: "account", email: "test@example.invalid" };
    const epoch = "account";
    const confirmed = newWorkspace();
    const { workspace, body } = await handleLocal(confirmed, { method: "POST", path: "/tasks", body: { title: "Original" } });
    const { id } = body as { id: string };
    expect(store.commit(0, { selection: { epoch, discoverSession: false, space: { kind: "account", user } } })).toBe(true);
    expect(store.commit(1, { data: { user, cursor: 1, confirmed: workspace, working: workspace, pending: [] } })).toBe(true);
    let minute = 0;
    const patch = async (fields: object) => {
      const task = (store.read()!.data as Replica).working.tasks[0];
      const reply = await execute({
        epoch, method: "PATCH", path: "/tasks/" + id, read: false, id: crypto.randomUUID(), taskChanges: false,
        authoredAt: `2026-11-28T12:0${minute++}:00Z`, body: { revision: task.revision, ...fields },
      });
      expect(reply.status).toBe(200);
      return reply;
    };
    const saved = () => store.read()!.data as Replica;

    // The first title goes through the narrow write, the priority through the whole document.
    await patch({ title: "First" });
    const [{ id: queued }] = saved().pending;
    const revision = saved().working.tasks[0].revision;
    await patch({ title: "Second" });
    await patch({ priority: 1 });
    expect(saved().pending).toEqual([{
      id: queued, method: "PATCH", path: "/tasks/" + id, authoredAt: "2026-11-28T12:02:00Z",
      body: { revision: 1, title: "Second", priority: 1 }, generatedIds: [],
    }]);
    expect(saved().working.tasks[0]).toMatchObject({ revision, data: { title: "Second", priority: 1 } });

    db.exec("CREATE TEMP TRIGGER fail_queue BEFORE UPDATE ON pending_operations BEGIN SELECT RAISE(ABORT, 'forced'); END");
    const before = store.read();
    await expect(patch({ title: "Lost" })).rejects.toThrow(/forced/);
    await expect(patch({ priority: 2 })).rejects.toThrow(/forced/);
    expect(store.read()).toEqual(before);
    db.exec("DROP TRIGGER fail_queue");

    const selected = { spaceId: "account:account", epoch };
    const generation = before!.generation;
    expect(scoped.claimOperation({ ...selected, epoch: "other" }, [])).toBeUndefined();
    expect(scoped.claimOperation(selected, [])).toMatchObject({ generation: generation + 1, advanced: true, operation: { id: queued } });
    // Sending it again is a retry of the same content.
    expect(scoped.claimOperation(selected, [])).toMatchObject({ generation: generation + 1, advanced: false, operation: { id: queued } });
    expect(scoped.claimOperation(selected, [queued])).toBeUndefined();
    // A merge evaluated before the send cannot be saved after it.
    expect(store.commit(generation, { data: { ...saved(), pending: [] } })).toBe(false);
    await patch({ title: "After" });
    await patch({ description: "More" });
    expect(saved().pending).toMatchObject([
      { id: queued, sent: true, body: { title: "Second", priority: 1 } }, { body: { title: "After", description: "More" } },
    ]);
    expect(saved().pending).toHaveLength(2);
  } finally {
    db.close();
  }
});

it("persists product mutations, reconciles the pending prefix and erases the account without touching the local space", async () => {
  const { createProfileStorage } = await import("@feito/core/sqlite/profile-storage");
  const { handleLocal, newWorkspace } = await import("@feito/core/product/local-executor");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, "https://synthetic.invalid");
    store.initialize();
    const local = { kind: "local" as const };
    const localWorkspace = newWorkspace();
    expect(store.commit(0, { selection: { epoch: "local", discoverSession: false, space: local },
      localIfMissing: { workspace: localWorkspace } })).toBe(true);
    const user = { id: "account", email: "test@example.invalid" };
    const selection = { epoch: "account", discoverSession: false, space: { kind: "account" as const, user } };
    expect(store.commit(1, { selection })).toBe(true);
    expect(store.read()).toEqual({ generation: 2, selection: { ...selection, revokeSession: undefined }, data: undefined });

    const confirmed = newWorkspace();
    const make = async (workspace: typeof confirmed, title: string) => (await handleLocal(workspace, {
      method: "POST", path: "/tasks", body: { title },
    })).workspace;
    const working = await make(await make(confirmed, "Task one"), "Task two");
    const op = editOperation;
    const replica = { user, cursor: 12, working, confirmed, pending: [
      { ...op, id: "first", body: null },
      { ...op, id: "second", body: undefined },
    ] };
    expect(store.commit(2, { data: replica })).toBe(true);
    expect(store.commit(2, {})).toBe(false);
    expect(store.read()?.data).toMatchObject({ cursor: 12, pending: [{ id: "first", body: null }, { id: "second" }] });

    const id = working.tasks.find((task) => task.data.title === "Task one")!.id;
    const changed = (await handleLocal(working, {
      method: "PATCH", path: "/tasks/" + id, body: { revision: 1, title: "Updated task" },
    })).workspace;
    expect(store.commit(3, { data: { ...replica, working: changed,
      pending: [replica.pending[1], { ...op, id: "third" }], cursor: 13 } })).toBe(true);
    expect(db.selectValue("SELECT title FROM tasks WHERE space_id = ? AND layer = 'working' AND id = ?", ["account:" + user.id, id]))
      .toBe("Updated task");
    expect(db.selectValues("SELECT id FROM pending_operations ORDER BY sequence")).toEqual(["second", "third"]);
    expect(store.commit(4, {
      selection: { epoch: "logout", discoverSession: false, revokeSession: "marker", space: { kind: "none" } },
      deleteAccount: user.id,
    })).toBe(true);
    expect(db.selectValues("SELECT id FROM spaces")).toEqual(["local"]);
    expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);
    expect(db.selectValue("SELECT count(*) FROM tasks")).toBe(0);
    expect(store.read()?.selection.revokeSession).toBe("marker");
    expect(store.commit(5, { selection: { epoch: "back", discoverSession: false, space: local } })).toBe(true);
    expect(store.read()?.data).toMatchObject({ workspace: { projects: [{ id: localWorkspace.projects[0].id }] } });
  } finally {
    db.close();
  }
});

it("keeps the workspace readable after SQLite reports a full database", async () => {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    db.exec(fixture);
    const store = createSqliteStorage(wasmDatabase(db), queries);
    const pages = Number(db.selectValue("PRAGMA page_count"));
    db.exec(`PRAGMA max_page_count = ${pages}`);
    expect(() => store.commitChanges({
      ...edit,
      queue: { kind: "append", operation: { ...editOperation, body: { ...editOperation.body, synthetic: "x".repeat(256 * 1024) } } },
    })).toThrow(/SQLITE_FULL|database or disk is full/i);
    expect(store.readTask(edit.selection, "task")).toMatchObject({ title: "Original task", revision: 1 });
    expect(store.readQueue(edit.selection)).toEqual([]);
  } finally {
    db.close();
  }
});

it("stores every theme of the contract", async () => {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const files = {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    };
    const store = createProfileStorage(wasmDatabase(db), files, "https://synthetic.invalid");
    store.initialize();
    const workspace = newWorkspace();
    workspace.preferences = { ...workspace.preferences, lightTheme: "solarized-light", darkTheme: "nord" };
    expect(store.commit(0, { selection: { epoch: "local", discoverSession: false, space: { kind: "local" } },
      localIfMissing: { workspace } })).toBe(true);

    const read = () => (store.read()?.data as { workspace: typeof workspace }).workspace;
    expect(read().preferences).toEqual(workspace.preferences);

    const choices = [...LIGHT_THEMES.map((lightTheme) => ({ lightTheme })), ...DARK_THEMES.map((darkTheme) => ({ darkTheme }))];
    for (const body of choices) {
      const changed = await handleLocal(read(), { method: "PATCH", path: "/preferences", body });
      expect(changed.status).toBe(200);
      expect(store.commit(store.read()!.generation, { data: { workspace: changed.workspace } })).toBe(true);
      expect(read().preferences).toMatchObject(body);
    }
  } finally {
    db.close();
  }
});

it("keeps an account selected before its first server snapshot arrives", async () => {
  const { createProfileStorage } = await import("@feito/core/sqlite/profile-storage");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, "https://synthetic.invalid");
    const user = { id: "pending-download", email: "pending@example.invalid" };
    store.initialize();
    expect(store.summary()).toMatchObject({
      generation: 0, selection: { space: { kind: "none" }, discoverSession: true }, loaded: false, pending: 0,
    });
    expect(store.commit(0, {
      selection: { epoch: "pending", space: { kind: "account", user }, discoverSession: false },
    })).toBe(true);
    store.initialize();
    expect(store.read()).toEqual({
      generation: 1,
      selection: { epoch: "pending", space: { kind: "account", user }, discoverSession: false, revokeSession: undefined },
      data: undefined,
    });
    expect(store.summary()).toMatchObject({ loaded: false, pending: 0 });
  } finally {
    db.close();
  }
});

it("keeps manual order, agenda layouts, the time format and the profile across saves and reads", async () => {
  const { createProfileStorage } = await import("@feito/core/sqlite/profile-storage");
  const { handleLocal, newWorkspace } = await import("@feito/core/product/local-executor");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const files = {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    };
    const run = async (workspace: ReturnType<typeof newWorkspace>, method: string, path: string, body?: unknown) =>
      (await handleLocal(workspace, { method, path, body })).workspace;
    let workspace = newWorkspace();
    for (const name of ["A", "B"]) workspace = await run(workspace, "POST", "/projects", { name });
    for (const name of ["casa", "rua"]) workspace = await run(workspace, "POST", "/labels", { name });
    const store = createProfileStorage(wasmDatabase(db), files, "https://synthetic.invalid");
    store.initialize();
    expect(store.commit(0, { selection: { epoch: "local", discoverSession: false, space: { kind: "local" } },
      localIfMissing: { workspace } })).toBe(true);

    const read = () => (store.read()?.data as { workspace: typeof workspace }).workspace;
    expect(read().projects.every((project) => !("position" in project.data))).toBe(true);

    const [a, b] = ["A", "B"].map((name) => workspace.projects.find((project) => project.data.name === name)!);
    const rua = workspace.labels.find((label) => label.data.name === "rua")!;
    workspace = await run(read(), "POST", `/projects/${b.id}/move`, { beforeId: a.id });
    workspace = await run(workspace, "POST", `/labels/${rua.id}/move`, {});
    workspace = await run(workspace, "PATCH", "/preferences", { todayLayout: "board", darkTheme: "nord", accent: "violet", todayTimeline: false, timeFormat: "12h", displayName: "Ana Souza", nickname: "Ana", avatar: "tux" });
    expect(store.commit(store.read()!.generation, { data: { workspace } })).toBe(true);

    const saved = read();
    expect(saved.preferences).toMatchObject({ todayLayout: "board", darkTheme: "nord", accent: "violet", todayTimeline: false, timeFormat: "12h", displayName: "Ana Souza", nickname: "Ana", avatar: "tux" });
    expect(saved.preferences).not.toHaveProperty("lightTheme");
    expect(saved.preferences).not.toHaveProperty("upcomingLayout");
    expect(saved.projects.find((project) => project.id === b.id)?.data.position).toBe(0);
    expect(saved.projects.find((project) => project.id === a.id)?.data.position).toBe(1);
    expect(saved.projects.find((project) => project.isInbox)?.data).not.toHaveProperty("position");
    const nav = (await handleLocal(saved, { method: "GET", path: "/navigation" })).body as {
      projects: { name: string }[]; labels: { name: string }[];
    };
    expect(nav.projects.map((project) => project.name)).toEqual(["B", "A"]);
    expect(nav.labels.map((label) => label.name)).toEqual(["casa", "rua"]);
    expect(db.selectObjects("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    db.close();
  }
});

it("keeps the parent project across saves, reads and project context", async () => {
  const { createProfileStorage } = await import("@feito/core/sqlite/profile-storage");
  const { handleLocal, newWorkspace } = await import("@feito/core/product/local-executor");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const files = {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    };
    const run = async (workspace: ReturnType<typeof newWorkspace>, method: string, path: string, body?: unknown) =>
      (await handleLocal(workspace, { method, path, body })).workspace;
    let workspace = newWorkspace();
    for (const name of ["A", "B"]) workspace = await run(workspace, "POST", "/projects", { name });
    const store = createProfileStorage(wasmDatabase(db), files, "https://synthetic.invalid");
    store.initialize();
    expect(store.commit(0, { selection: { epoch: "local", discoverSession: false, space: { kind: "local" } },
      localIfMissing: { workspace } })).toBe(true);

    const read = () => (store.read()?.data as { workspace: typeof workspace }).workspace;
    expect(read().projects.every((project) => !("parentId" in project.data))).toBe(true);

    const [a, b] = ["A", "B"].map((name) => workspace.projects.find((project) => project.data.name === name)!);
    workspace = await run(read(), "POST", `/projects/${b.id}/move`, { parentId: a.id });
    expect(store.commit(store.read()!.generation, { data: { workspace } })).toBe(true);
    expect(read().projects.find((project) => project.id === b.id)?.data.parentId).toBe(a.id);
    const spaceId = db.selectValue("SELECT space_id FROM projects WHERE id = ? AND layer = 'working'", [b.id]);
    const context = JSON.parse(String(db.selectValue(queries.projectContext, [spaceId!, "working", b.id])));
    expect(context.projects[0].data.parentId).toBe(a.id);

    workspace = await run(read(), "POST", `/projects/${b.id}/move`, { parentId: null });
    expect(store.commit(store.read()!.generation, { data: { workspace } })).toBe(true);
    expect(read().projects.find((project) => project.id === b.id)?.data).not.toHaveProperty("parentId");
    expect(db.selectValue("SELECT parent_id FROM projects WHERE id = ?", [b.id])).toBeNull();
  } finally {
    db.close();
  }
});

it("stores comments in each layer, removes them with their task", async () => {
  const { handleLocal, newWorkspace } = await import("@feito/core/product/local-executor");
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createSqliteStorage(wasmDatabase(db), queries);
    const profile = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, "https://synthetic.invalid");
    let workspace = newWorkspace();
    const send = async (method: string, path: string, body?: unknown) => {
      const result = await handleLocal(workspace, { method, path, body, authoredAt: "2026-11-22T00:00:00Z" });
      workspace = result.workspace;
      return result.body as { id: string; revision: number; projectId: string };
    };
    const task = await send("POST", "/tasks", { title: "Commented" });
    const other = await send("POST", "/tasks", { title: "Other" });
    const comment = await send("POST", `/tasks/${task.id}/comments`, { body: "First" });
    await send("POST", `/tasks/${other.id}/comments`, { body: "Elsewhere" });
    await send("PATCH", `/comments/${comment.id}`, { revision: 1, body: "Edited" });
    const selection = { generation: 1, epoch: "epoch", spaceId: "local", discoverSession: false };
    store.importProfile({ selection, local: { id: "local", workspace }, remotes: [] });

    const readWorkspace = () => JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["local", "working"])));
    expect(readWorkspace().comments).toEqual(expect.arrayContaining(workspace.comments));
    expect(readWorkspace().comments).toHaveLength(2);
    const detail = await store.taskDetail({ ...selection, generation: 1 }, task.id);
    expect(detail).toMatchObject({ status: 200, body: { commentCount: 1 } });
    const projectPath = `/projects/${task.projectId}`;
    const project = await handleLocal(workspace, { method: "GET", path: projectPath });
    expect(await store.projectDetail(selection, task.projectId, projectPath)).toEqual({ status: 200, body: project.body });
    const listed = await handleLocal(readWorkspace(), { method: "GET", path: `/tasks/${task.id}/comments` });
    expect(listed.body).toMatchObject({ comments: [{ id: comment.id, revision: 2, body: "Edited", editedAt: expect.any(String) }] });

    await send("DELETE", `/tasks/${task.id}?revision=1`);
    expect(profile.commit(1, { data: { workspace } })).toBe(true);
    expect(readWorkspace().comments.map(({ data }: { data: { body: string } }) => data.body)).toEqual(["Elsewhere"]);
    expect(db.selectValue("SELECT count(*) FROM task_comments")).toBe(1);
    expect(db.selectObjects("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    db.close();
  }
});

it("stores focus sessions in each layer, updates and removes them", async () => {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    const store = createSqliteStorage(wasmDatabase(db), queries);
    const profile = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, "https://synthetic.invalid");
    let workspace = newWorkspace();
    const send = async (method: string, path: string, body?: unknown, authoredAt = "2026-11-22T10:00:00Z") => {
      const result = await handleLocal(workspace, { method, path, body, authoredAt });
      expect(result.status).toBeLessThan(400);
      workspace = result.workspace;
      return result.body as { id: string; revision: number; projectId: string };
    };
    const settings = { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 };
    const first = await send("POST", "/focus-sessions", { scope: { kind: "free" }, settings });
    const second = await send("POST", "/focus-sessions", { scope: { kind: "free" }, settings }, "2026-11-22T11:00:00Z");
    const selection = { generation: 1, epoch: "epoch", spaceId: "local", discoverSession: false };
    store.importProfile({ selection, local: { id: "local", workspace }, remotes: [] });

    const readWorkspace = () => JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["local", "working"])));
    expect(readWorkspace().focusSessions).toEqual(expect.arrayContaining(workspace.focusSessions));
    expect(readWorkspace().focusSessions.find(({ id }: { id: string }) => id === first.id).data.endedAt)
      .toBe("2026-11-22T11:00:00Z");

    await send("POST", `/focus-sessions/${second.id}/pause`, { segment: 0 }, "2026-11-22T11:10:00Z");
    await send("DELETE", `/focus-sessions/${first.id}?revision=2`);
    expect(profile.commit(1, { data: { workspace } })).toBe(true);
    expect(readWorkspace().focusSessions).toEqual([
      expect.objectContaining({ id: second.id, revision: 2, data: expect.objectContaining({
        segments: [expect.objectContaining({ pausedAt: "2026-11-22T11:10:00Z" })],
      }) }),
    ]);
    expect(db.selectValue("SELECT count(*) FROM focus_sessions")).toBe(1);
    expect(db.selectObjects("PRAGMA foreign_key_check")).toEqual([]);
  } finally {
    db.close();
  }
});

describe("scoped SQLite commits", () => {
  it("rolls back working rows when queueing fails and reports generation conflicts between tabs", async () => {
    const sqlite = await sqlite3InitModule();
    const db = new sqlite.oo1.DB(":memory:", "ct");
    try {
      migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
      const store = createSqliteStorage(wasmDatabase(db), queries);
      const workspace = newWorkspace();
      const created = await handleLocal(workspace, {
        method: "POST", path: "/tasks", body: { title: "Original" }, authoredAt: "2026-11-22T10:00:00Z",
      });
      const taskId = (created.body as { id: string }).id;
      const selection = { generation: 1, epoch: "epoch", spaceId: "remote", discoverSession: false };
      store.importProfile({
        selection: { ...selection, currentServerId: "remote" },
        remotes: [{
          id: "remote", origin: "https://feito.test", cursor: 1,
          user: { id: "57c8cdab-838a-4538-a3ef-6b3933aff16b", email: "ana@feito.test" },
          confirmed: created.workspace, working: created.workspace, pending: [],
        }],
      });

      // Trigger that fails when appending to the queue: the task update must roll back atomically.
      db.exec("CREATE TRIGGER fail_queue BEFORE INSERT ON pending_operations BEGIN SELECT RAISE(ABORT, 'queue boom'); END;");
      await expect(store.executeMutation({ spaceId: "remote", epoch: "epoch", generation: 1 }, {
        id: "op-fail", method: "PATCH", path: `/tasks/${taskId}`, body: { revision: 1, title: "Não gravar" },
        authoredAt: "2026-11-22T10:05:00Z",
      })).rejects.toThrow(/queue boom/);
      expect(db.selectValue("SELECT title FROM tasks WHERE space_id = 'remote' AND layer = 'working' AND id = ?", [taskId]))
        .toBe("Original");
      expect(db.selectValue("SELECT generation FROM selection WHERE id = 1")).toBe(1);
      db.exec("DROP TRIGGER fail_queue;");

      // Another tab advances generation before commitChanges runs -> returns "conflict" without modifying rows.
      const conflict = store.commitChanges({
        selection: { spaceId: "remote", epoch: "epoch", generation: 0 },
        changes: { preferences: { ...created.workspace.preferences, theme: "dark" } },
        queue: {
          kind: "append",
          operation: {
            id: "op-stale", method: "PATCH", path: "/preferences", body: { theme: "dark" },
            authoredAt: "2026-11-22T10:06:00Z",
          },
        },
        touched: { preferences: true },
      });
      expect(conflict).toBe("conflict");
      expect(db.selectValue("SELECT theme FROM preferences WHERE space_id = 'remote' AND layer = 'working'"))
        .toBe(created.workspace.preferences.theme);
      expect(db.selectValue("SELECT count(*) FROM pending_operations")).toBe(0);
    } finally {
      db.close();
    }
  });

  it("matches MemoryStore row for row across product, comments, focus and preferences commands and records touched IDs", async () => {
    const sqlite = await sqlite3InitModule();
    const db = new sqlite.oo1.DB(":memory:", "ct");
    try {
      migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
      const allQueries = Object.fromEntries(
        Object.entries(queryFiles).map(([key, file]) => [key, readSql("queries/" + file)]),
      ) as Parameters<typeof createSqliteStorage>[1];
      const store = createSqliteStorage(wasmDatabase(db), allQueries);
      const profileSql = {
        "read-layer.sql": readSql("queries/read-layer.sql"),
        "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
      };
      const profile = createProfileStorage(wasmDatabase(db), profileSql, "https://feito.test");
      const product = createSqliteProduct(profile, store);

      let memory = newWorkspace();
      const selection = { generation: 1, epoch: "epoch", spaceId: "remote", discoverSession: false };
      store.importProfile({
        selection: { ...selection, currentServerId: "remote" },
        remotes: [{
          id: "remote", origin: "https://feito.test", cursor: 1,
          user: { id: "57c8cdab-838a-4538-a3ef-6b3933aff16b", email: "ana@feito.test" },
          confirmed: memory, working: memory, pending: [],
        }],
      });

      let opCounter = 0;
      const run = async (method: string, path: string, body?: unknown, extra: { taskChanges?: boolean } = {}) => {
        const id = `op-${++opCounter}`;
        const authoredAt = `2026-11-22T10:${String(opCounter).padStart(2, "0")}:00Z`;
        const sqlReply = await product({
          id, epoch: "epoch", read: false, method, path, body, authoredAt, taskChanges: Boolean(extra.taskChanges),
        });
        expect(sqlReply.status, `${method} ${path}`).toBeLessThan(400);
        // Extract any generated ID from the response so MemoryStore creates the same IDs.
        const unwrapped = extra.taskChanges && sqlReply.body && typeof sqlReply.body === "object" && "result" in sqlReply.body
          ? (sqlReply.body as { result: Record<string, unknown> }).result
          : (sqlReply.body as Record<string, unknown> | null);
        const generatedIds: string[] = [];
        if (method === "POST" && unwrapped && typeof unwrapped.id === "string") generatedIds.push(unwrapped.id);
        if (unwrapped && typeof unwrapped.occurrenceId === "string" && (method === "POST" || method === "PUT")) {
          generatedIds.push(unwrapped.occurrenceId);
        }
        const pendingBefore = db.selectObjects("SELECT id, method, path FROM pending_operations WHERE space_id = 'remote'");
        const memReply = await handleLocal(memory, {
          method, path, body, authoredAt, taskChanges: extra.taskChanges,
          generatedIds: generatedIds.length ? generatedIds : undefined,
          // Keep revision aligned when SQLite amended an unsent operation.
          replay: true,
        });
        expect(memReply.status, `memory ${method} ${path}`).toBe(sqlReply.status);
        memory = memReply.workspace;
        void pendingBefore;
        return unwrapped;
      };

      const project = await run("POST", "/projects", { name: "Trabalho" }) as { id: string; revision: number };
      const section = await run("POST", `/projects/${project.id}/sections`, { name: "Sprint" }) as { id: string; revision: number };
      const label = await run("POST", "/labels", { name: "urgente" }) as { id: string; revision: number };
      const root = await run("POST", "/tasks", {
        title: "Principal", projectId: project.id, sectionId: section.id, labelIds: [label.id],
      }, { taskChanges: true }) as { id: string; revision: number };
      const child = await run("POST", "/tasks", { title: "Sub", parentId: root.id }, { taskChanges: true }) as { id: string; revision: number };
      const editedRoot = await run("PATCH", `/tasks/${root.id}`, {
        revision: root.revision, title: "Principal editado",
      }, { taskChanges: true }) as { id: string; revision: number };
      const comment = await run("POST", `/tasks/${child.id}/comments`, { body: "Nota" }) as { id: string; revision: number };
      await run("PATCH", `/comments/${comment.id}`, { revision: comment.revision, body: "Nota editada" });
      await run("POST", `/tasks/${root.id}/complete`, {
        revision: editedRoot.revision, includeChildren: true,
      }, { taskChanges: true });
      const childRow = db.selectObject(
        "SELECT revision FROM tasks WHERE space_id = 'remote' AND layer = 'working' AND id = ?", [child.id],
      ) as { revision: number };
      await run("POST", `/tasks/${child.id}/reopen`, { revision: childRow.revision }, { taskChanges: true });
      await run("PATCH", "/preferences", { theme: "dark", todayTimeline: true });
      const session = await run("POST", "/focus-sessions", {
        scope: { kind: "free" }, settings: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 },
      }) as { id: string; revision: number };
      await run("POST", `/focus-sessions/${session.id}/pause`, { segment: 0 });
      await run("DELETE", `/sections/${section.id}?revision=1`);
      await run("DELETE", `/labels/${label.id}?revision=1`);
      const finished = await run("POST", "/projects", { name: "Encerrado" }) as { id: string; revision: number };
      const done = await run("POST", "/tasks", { title: "Feita", projectId: finished.id }, { taskChanges: true }) as { id: string; revision: number };
      await run("POST", `/tasks/${done.id}/complete`, { revision: done.revision }, { taskChanges: true });
      await run("DELETE", `/projects/${finished.id}?revision=${finished.revision}`);
      const busy = await run("POST", "/projects", { name: "Em andamento" }) as { id: string; revision: number };
      await run("POST", "/tasks", { title: "Aberta", projectId: busy.id }, { taskChanges: true });
      await run("DELETE", `/projects/${busy.id}?revision=${busy.revision}&withTasks=true`);
      expect(memory.tasks.some((task) => task.id === done.id)).toBe(false);

      // Every queued operation has a valid `touched` JSON recorded.
      const ops = db.selectObjects("SELECT id, touched FROM pending_operations WHERE space_id = 'remote'");
      expect(ops.length).toBeGreaterThan(0);
      for (const op of ops) {
        expect(typeof op.touched).toBe("string");
        expect(() => JSON.parse(String(op.touched))).not.toThrow();
      }

      // Compare the working layer in SQLite with MemoryStore (ignoring revisions that stayed put on amends).
      const stored = JSON.parse(String(db.selectValue(readSql("queries/read-layer.sql"), ["remote", "working"])));
      expect(stored.preferences).toEqual(memory.preferences);
      expect(stored.projects.map((p: { id: string; data: { name: string } }) => [p.id, p.data.name]).sort())
        .toEqual(memory.projects.map((p) => [p.id, p.data.name]).sort());
      expect(stored.sections).toEqual([]);
      expect(stored.labels).toEqual([]);
      expect(stored.taskLabels).toEqual([]);
      expect(stored.tasks.map((t: { id: string; sectionId: string | null; data: { title: string; completedAt: string | null } }) =>
        [t.id, t.sectionId, t.data.title, t.data.completedAt]).sort())
        .toEqual(memory.tasks.map((t) => [t.id, t.sectionId, t.data.title, t.data.completedAt]).sort());
      expect(stored.comments.map((c: { id: string; data: { body: string } }) => [c.id, c.data.body]))
        .toEqual(memory.comments.map((c) => [c.id, c.data.body]));
      expect(stored.focusSessions.map((f: { id: string; data: { segments: unknown[] } }) => [f.id, f.data.segments.length]))
        .toEqual(memory.focusSessions.map((f) => [f.id, f.data.segments.length]));
      expect(db.selectObjects("PRAGMA foreign_key_check")).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("matches handleLocal on every read route without ever calling read-layer.sql", async () => {
    const sqlite = await sqlite3InitModule();
    const db = new sqlite.oo1.DB(":memory:", "ct");
    try {
      migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
      const store = createSqliteStorage(wasmDatabase(db), queries);
      const profileQueries = {
        "read-layer.sql": readSql("queries/read-layer.sql"),
        "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
      };
      const profile = createProfileStorage(wasmDatabase(db), profileQueries, "https://feito.test");
      const product = createSqliteProduct(profile, store);

      let workspace = newWorkspace();
      const mutate = async (method: string, path: string, body?: unknown) => {
        const res = await handleLocal(workspace, { method, path, body });
        expect(res.status, `${method} ${path}`).toBeLessThan(400);
        workspace = res.workspace;
        return res.body as Record<string, unknown>;
      };
      const today = (await mutate("GET", "/me")).referenceDate as string;
      const proj = await mutate("POST", "/projects", { name: "Trabalho" }) as { id: string };
      const archived = await mutate("POST", "/projects", { name: "Arquivo" }) as { id: string; revision: number };
      const sec = await mutate("POST", `/projects/${proj.id}/sections`, { name: "Backlog" }) as { id: string };
      const lbl = await mutate("POST", "/labels", { name: "foco" }) as { id: string };
      const tToday = await mutate("POST", "/tasks", {
        title: "Revisar orçamento", description: "Café e relatório", projectId: proj.id, sectionId: sec.id,
        dueDate: today, priority: 1, labelIds: [lbl.id],
      }) as { id: string; revision: number };
      const tSub = await mutate("POST", "/tasks", { title: "Subtarefa", parentId: tToday.id }) as { id: string; revision: number };
      await mutate("POST", `/tasks/${tSub.id}/complete`, { revision: tSub.revision });
      const tOverdue = await mutate("POST", "/tasks", { title: "Atrasada", dueDate: "2020-01-01", labelIds: [lbl.id] }) as { id: string };
      await mutate("POST", "/tasks", { title: "No arquivo", projectId: archived.id, dueDate: today, labelIds: [lbl.id] });
      await mutate("POST", `/projects/${archived.id}/archive`, { revision: archived.revision });
      await mutate("POST", `/tasks/${tToday.id}/comments`, { body: "Comentário" });
      const session = await mutate("POST", "/focus-sessions", {
        scope: { kind: "project", projectId: proj.id },
        settings: { focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 },
      }) as { id: string };

      const epoch = "reads-parity";
      store.importProfile({
        selection: { generation: 1, epoch, spaceId: "local", discoverSession: false },
        local: { id: "local", workspace },
        remotes: [],
      });

      const select = vi.spyOn(db, "selectValue");
      const routes: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
        { method: "GET", path: "/me" },
        { method: "GET", path: "/navigation" },
        { method: "GET", path: "/projects" },
        { method: "GET", path: "/projects?status=archived" },
        { method: "GET", path: `/projects/${proj.id}?includeCompleted=true` },
        { method: "GET", path: "/labels" },
        { method: "GET", path: `/labels/${lbl.id}/tasks?limit=1` },
        { method: "GET", path: `/tasks/${tToday.id}` },
        { method: "GET", path: `/tasks/${tToday.id}/comments` },
        { method: "GET", path: `/tasks/${tSub.id}/history` },
        { method: "GET", path: "/views/today?includeCompleted=true" },
        { method: "GET", path: "/views/upcoming" },
        { method: "GET", path: "/views/postponed" },
        { method: "GET", path: "/views/activity" },
        { method: "GET", path: `/views/completed?from=${today}&to=${today}` },
        { method: "GET", path: "/focus-sessions/current" },
        { method: "GET", path: `/focus-sessions/${session.id}` },
        { method: "GET", path: `/focus-sessions?from=${today}&to=${today}` },
        { method: "POST", path: "/search", body: { text: "cafe", includeCompleted: true } },
        { method: "POST", path: "/search", body: { labelId: lbl.id, limit: 1 } },
        { method: "POST", path: "/search", body: { date: { kind: "overdue" } } },
        { method: "POST", path: "/search", body: { priority: 1 } },
      ];
      for (const { method, path, body } of routes) {
        const expected = await handleLocal(workspace, { method, path, body });
        const actual = await product({
          epoch, read: true, method, path, body, authoredAt: new Date().toISOString(), taskChanges: false,
        });
        expect(actual.status, `${method} ${path}`).toBe(expected.status);
        expect(actual.body, `${method} ${path}`).toEqual(expected.body);
      }
      expect(select.mock.calls.filter(([sql]) => sql === profileQueries["read-layer.sql"])).toEqual([]);
      void tOverdue;
    } finally {
      db.close();
    }
  });
});

it("lists the kept accounts with their queues and moves one to a new address without copying it", async () => {
  const sqlite = await sqlite3InitModule();
  const db = new sqlite.oo1.DB();
  try {
    migrateSqlite(wasmDatabase(db), sqlite.version.libVersionNumber, migrations);
    let origin = "https://old.synthetic.invalid";
    const store = createProfileStorage(wasmDatabase(db), {
      "read-layer.sql": readSql("queries/read-layer.sql"),
      "apply-snapshot.sql": readSql("queries/apply-snapshot.sql"),
    }, () => origin);
    store.initialize();
    const user = { id: "moving", email: "moving@example.invalid" };
    const workspace = newWorkspace();
    expect(store.accounts()).toEqual([]);
    expect(store.commit(0, {
      selection: { epoch: "first", space: { kind: "account", user }, discoverSession: false },
      data: { user, cursor: 1, confirmed: workspace, working: workspace, pending: [] },
    })).toBe(true);
    db.exec(`INSERT INTO pending_operations (space_id, id, sequence, method, path, authored_at)
      VALUES ('account:moving', 'queued', 1, 'POST', '/tasks', '2026-12-16T12:00:00.000Z')`);
    expect(store.accounts()).toEqual([{ user, origin: "https://old.synthetic.invalid", pending: 1 }]);

    // The server moved: the same account, selected again under the new address, keeps its row and its queue.
    origin = "https://new.synthetic.invalid";
    expect(store.commit(1, { selection: { epoch: "first", space: { kind: "account", user }, discoverSession: false } })).toBe(true);
    expect(store.accounts()).toEqual([{ user, origin: "https://new.synthetic.invalid", pending: 1 }]);
    expect(db.selectValue("SELECT count(*) FROM spaces WHERE kind = 'remote'")).toBe(1);
  } finally {
    db.close();
  }
});
