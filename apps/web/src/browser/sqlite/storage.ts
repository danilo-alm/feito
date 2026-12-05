import type { Database, SqlValue } from "@sqlite.org/sqlite-wasm";
import type { FocusSession } from "@feito/core/domain/focus";
import type { Project, Task, TaskComment } from "@feito/core/domain/product";
import {
  mergeTouched, snapshotPayloadForWorkspace, touchedFromSnapshotChanges, touchedRecords, type TouchedRecords,
} from "@feito/core/product/changeset";
import { notFound } from "@feito/core/product/errors";
import {
  handleLocal, handleScopedLocal, type LocalRequest, type LocalStore, type RevisionCollection, type Workspace,
} from "@feito/core/product/local-executor";
import { buildScopedProduct, type SqliteScopePayload } from "@feito/core/product/local-workspace";
import {
  amendedRecord, planQueueUpdate, queuedOperation, ReplicaSyncError, type Operation, type ReplicaUpdate,
} from "@feito/core/product/replica";
import type {
  SQLiteChangesCommit, SQLiteChangesResult, SQLiteClaim, SQLiteCommit, SQLiteProfile, SQLiteSelection, SQLiteTitleEdit,
} from "@feito/core/product/sqlite-batches";
import type { Preferences } from "@feito/core/types";

export const queryFiles = {
  task: "task.sql",
  taskContext: "task-context.sql",
  projectContext: "project-context.sql",
  projectTasks: "project-tasks.sql",
  children: "children.sql",
  selection: "check-selection.sql",
  updateTitle: "update-task-title.sql",
  appendOperation: "append-operation.sql",
  amendOperation: "amend-operation.sql",
  nextOperation: "next-operation.sql",
  markSent: "mark-operation-sent.sql",
  advanceSequence: "advance-sequence.sql",
  advanceGeneration: "advance-generation.sql",
  pendingOperation: "pending-operation.sql",
  queue: "queue.sql",
  importProfile: "import-profile.sql",
  loadScope: "load-scope.sql",
  applyChanges: "apply-changes.sql",
  commentContext: "comment-context.sql",
  taskComments: "task-comments.sql",
  focusSessions: "focus-sessions.sql",
  setOperationTouched: "set-operation-touched.sql",
  applySnapshot: "apply-snapshot.sql",
  copyTouched: "copy-touched.sql",
} as const;

type Queries = Record<keyof typeof queryFiles, string>;

const minimum = 3_038_000;

export function migrateSqlite(db: Database, versionNumber: number, migrations: readonly string[]) {
  if (versionNumber < minimum) throw new Error("SQLite 3.38 or later is required");
  db.exec("PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY;");
  db.transaction("IMMEDIATE", () => {
    const version = db.selectValue("PRAGMA user_version");
    if (typeof version !== "number" || version < 0 || version > migrations.length
      || (version === 0 && db.selectValue("SELECT 1 FROM sqlite_schema LIMIT 1") !== undefined)) {
      throw new Error("Unsupported SQLite workspace schema");
    }
    if (version === migrations.length) return;
    for (const script of migrations.slice(version)) db.exec(script);
    db.exec("PRAGMA user_version = " + migrations.length);
  });
}

function readOperation(row: Record<string, SqlValue>): Operation {
  return {
    id: String(row.id), method: String(row.method), path: String(row.path), authoredAt: String(row.authored_at),
    ...(typeof row.body === "string" && { body: JSON.parse(row.body) as unknown }),
    ...(typeof row.generated_ids === "string" && { generatedIds: JSON.parse(row.generated_ids) as string[] }),
    ...(row.sent === 1 && { sent: true as const }),
  };
}

class StaleSelectionError extends Error {}

const revisionTables: Record<RevisionCollection, string> = {
  tasks: "tasks",
  projects: "projects",
  sections: "sections",
  labels: "labels",
  comments: "task_comments",
  "focus-sessions": "focus_sessions",
};

function splitStatements(script: string) {
  return script.split(/;\s*(?:\n|$)/).map((part) => part.trim()).filter(Boolean);
}

export function createSqliteStorage(db: Database, sql: Queries) {
  const applyStatements = splitStatements(sql.applyChanges);
  const applySnapshotStatements = splitStatements(sql.applySnapshot);
  const copyTouchedStatements = splitStatements(sql.copyTouched);

  function generation({ spaceId, epoch }: Omit<SQLiteSelection, "generation">) {
    return db.selectValue(sql.selection, [spaceId, epoch]);
  }

  function createScopedStore(
    selection: SQLiteSelection, layer: "working" | "confirmed" = "working", inTransaction = false,
  ): LocalStore {
    const runRead = <T>(fn: () => T) => inTransaction ? fn() : db.transaction("DEFERRED", fn);
    const assertCurrent = () => {
      if (!inTransaction && generation(selection) !== selection.generation) throw new StaleSelectionError();
    };
    const readPreferences = (): Preferences => {
      const row = db.selectObject(
        "SELECT timezone, theme, locale, today_layout, upcoming_layout, light_theme, dark_theme, accent, today_timeline FROM preferences WHERE space_id = ?1 AND layer = ?2",
        [selection.spaceId, layer],
      );
      if (!row) throw new StaleSelectionError();
      return {
        timezone: String(row.timezone),
        theme: row.theme as Preferences["theme"],
        ...(typeof row.locale === "string" && { locale: row.locale as Preferences["locale"] }),
        ...(typeof row.today_layout === "string" && { todayLayout: row.today_layout as Preferences["todayLayout"] }),
        ...(typeof row.upcoming_layout === "string" && { upcomingLayout: row.upcoming_layout as Preferences["upcomingLayout"] }),
        ...(typeof row.light_theme === "string" && { lightTheme: row.light_theme as Preferences["lightTheme"] }),
        ...(typeof row.dark_theme === "string" && { darkTheme: row.dark_theme as Preferences["darkTheme"] }),
        ...(typeof row.accent === "string" && { accent: row.accent as Preferences["accent"] }),
        ...(typeof row.today_timeline === "number" && { todayTimeline: row.today_timeline === 1 }),
      };
    };
    return {
      async loadScope(scope, now) {
        return runRead(() => {
          assertCurrent();
          const json = db.selectValue(sql.loadScope, [selection.spaceId, layer, JSON.stringify(scope)]);
          if (typeof json !== "string") throw new StaleSelectionError();
          return buildScopedProduct(JSON.parse(json) as SqliteScopePayload, scope, now);
        });
      },
      async revisionOf(collection, id) {
        return runRead(() => {
          assertCurrent();
          const value = db.selectValue(
            `SELECT revision FROM ${revisionTables[collection]} WHERE space_id = ?1 AND layer = ?2 AND id = ?3`,
            [selection.spaceId, layer, id],
          );
          return typeof value === "number" ? value : undefined;
        });
      },
      async me() {
        return runRead(() => {
          assertCurrent();
          const inboxProjectId = db.selectValue(
            "SELECT id FROM projects WHERE space_id = ?1 AND layer = ?2 AND is_inbox = 1",
            [selection.spaceId, layer],
          );
          if (typeof inboxProjectId !== "string") throw new StaleSelectionError();
          return { preferences: readPreferences(), inboxProjectId };
        });
      },
      async preferences() {
        return runRead(() => {
          assertCurrent();
          return readPreferences();
        });
      },
      async readComments(taskId) {
        return runRead(() => {
          assertCurrent();
          const json = db.selectValue(sql.taskComments, [selection.spaceId, layer, taskId]);
          if (typeof json !== "string") throw notFound();
          const parsed = JSON.parse(json) as { exists: number; comments: TaskComment[] };
          if (!parsed.exists) throw notFound();
          return parsed.comments;
        });
      },
      async loadCommentContext(target, now) {
        return runRead(() => {
          assertCurrent();
          const json = db.selectValue(sql.commentContext, [
            selection.spaceId, layer, "taskId" in target ? target.taskId : null, "commentId" in target ? target.commentId : null,
          ]);
          if (typeof json !== "string") return undefined;
          const parsed = JSON.parse(json) as { task: Task; project: Project; comment: TaskComment | null; count: number };
          if ("commentId" in target && !parsed.comment) return undefined;
          return { task: parsed.task, project: parsed.project, comment: parsed.comment ?? undefined, count: parsed.count, now };
        });
      },
      async readFocusSessions() {
        return runRead(() => {
          assertCurrent();
          const json = db.selectValue(sql.focusSessions, [selection.spaceId, layer]);
          return typeof json === "string" ? JSON.parse(json) as FocusSession[] : [];
        });
      },
      async loadFocusContext(sessionId, now) {
        return runRead(() => {
          assertCurrent();
          const json = db.selectValue(sql.focusSessions, [selection.spaceId, layer]);
          const sessions = typeof json === "string" ? JSON.parse(json) as FocusSession[] : [];
          const session = sessionId === null ? undefined : sessions.find(({ id }) => id === sessionId);
          if (sessionId !== null && !session) return undefined;
          const active = sessions.filter((item) => item.data.endedAt === null && item.id !== sessionId);
          return { session, active, now };
        });
      },
      async workspace() {
        throw new Error("Scoped SQLite mutations must not load the whole workspace");
      },
    };
  }

  function scoped(selection: SQLiteSelection, query: string, id: string) {
    return db.transaction("DEFERRED", () => {
      if (generation(selection) !== selection.generation) return undefined;
      return db.selectObjects(query, [selection.spaceId, "working", id]);
    });
  }

  function workspaceContext(selection: SQLiteSelection, query: string, id: string) {
    return db.transaction("DEFERRED", () => {
      if (generation(selection) !== selection.generation) return undefined;
      const json = db.selectValue(query, [selection.spaceId, "working", id]);
      return {
        workspace: typeof json === "string" ? JSON.parse(json) as Workspace : undefined,
        pending: db.selectValue("SELECT kind FROM spaces WHERE id = ?", [selection.spaceId]) === "remote"
          ? db.selectObjects(sql.queue, [selection.spaceId]).map(readOperation) : undefined,
      };
    });
  }

  const storage = {
    importProfile(profile: SQLiteProfile) {
      db.transaction("IMMEDIATE", () => {
        db.exec({ sql: sql.importProfile, bind: [JSON.stringify(profile)] });
      });
    },
    readTask: (selection: SQLiteSelection, id: string) => scoped(selection, sql.task, id)?.[0],
    readProjectTasks: (selection: SQLiteSelection, id: string) => scoped(selection, sql.projectTasks, id),
    readQueue(selection: SQLiteSelection) {
      return db.transaction("DEFERRED", () => {
        if (generation(selection) !== selection.generation) return undefined;
        return db.selectObjects(sql.queue, [selection.spaceId]);
      });
    },

    async taskDetail(selection: SQLiteSelection, id: string) {
      const scope = workspaceContext(selection, sql.taskContext, id);
      if (!scope) return "conflict";
      if (!scope.workspace) return null;
      const result = await handleLocal(scope.workspace, { path: "/tasks/" + id, method: "GET" });
      return { status: result.status, body: result.body };
    },

    async projectDetail(selection: SQLiteSelection, id: string, path: string) {
      const scope = workspaceContext(selection, sql.projectContext, id);
      if (!scope) return "conflict";
      if (!scope.workspace) return null;
      const result = await handleLocal(scope.workspace, { path, method: "GET" });
      return { status: result.status, body: result.body };
    },

    async editTitle(selection: SQLiteSelection, taskId: string, input: {
      id: string;
      authoredAt: string;
      taskChanges?: boolean;
      body: { revision: number; title: string };
    }) {
      if (Object.keys(input.body).some((field) => field !== "revision" && field !== "title")) {
        return { status: 400, body: { error: { code: "VALIDATION_ERROR", message: "Only title edits are supported" } } };
      }
      const scope = workspaceContext(selection, sql.taskContext, taskId);
      if (!scope) return "conflict";
      if (!scope.workspace) return null;
      const request = {
        ...input, path: "/tasks/" + taskId, method: "PATCH", revision: selection.generation,
        body: { revision: input.body.revision, title: input.body.title },
      };
      const amends = scope.pending && amendedRecord(scope.pending, request);
      const result = await handleLocal(scope.workspace, { ...request, amends });
      if (result.status < 400) {
        const task = result.workspace.tasks.find((candidate) => candidate.id === taskId);
        if (!task) return "conflict";
        const operation = scope.pending && queuedOperation(scope.pending, request, result);
        const commit = storage.commitTitle({
          selection, taskId, revision: input.body.revision, title: task.data.title, operation, amend: amends !== undefined,
        });
        if (typeof commit === "string") return commit;
      }
      return { status: result.status, body: result.body };
    },

    /** Takes the next operation to send. Advancing the generation makes a change still being evaluated start over. */
    claimOperation(selection: Omit<SQLiteSelection, "generation">, done: readonly string[]): SQLiteClaim | undefined {
      return db.transaction("IMMEDIATE", () => {
        const current = generation(selection);
        if (typeof current !== "number") return undefined;
        const row = db.selectObject(sql.nextOperation, [selection.spaceId, JSON.stringify(done)]);
        if (!row) return undefined;
        const operation = readOperation(row);
        if (operation.sent) return { generation: current, operation, advanced: false };
        db.exec({ sql: sql.markSent, bind: [selection.spaceId, operation.id] });
        const next = db.selectValue(sql.advanceGeneration, [selection.spaceId, selection.epoch, current]);
        if (typeof next !== "number") throw new Error("Invalid workspace generation");
        return { generation: next, operation: { ...operation, sent: true }, advanced: true };
      });
    },

    commitChanges({ selection, changes, queue, touched }: SQLiteChangesCommit): SQLiteChangesResult {
      const { spaceId, epoch } = selection;
      return db.transaction("IMMEDIATE", (): SQLiteChangesResult => {
        const current = generation(selection);
        if (current === undefined) return "conflict";
        if (queue?.kind === "append") {
          const { operation } = queue;
          const body = operation.body === undefined ? null : JSON.stringify(operation.body);
          const generatedIds = operation.generatedIds === undefined ? null : JSON.stringify(operation.generatedIds);
          const existing = db.selectObject(sql.pendingOperation, [spaceId, operation.id]);
          if (existing) {
            if (existing.path !== operation.path || existing.method !== operation.method
              || existing.authored_at !== operation.authoredAt || existing.body !== body
              || existing.generated_ids !== generatedIds) {
              throw new Error("Operation ID reused for a different edit");
            }
            return "duplicate";
          }
        }

        if (current !== selection.generation) return "conflict";
        const remote = db.selectValue("SELECT kind FROM spaces WHERE id = ?", [spaceId]) === "remote";
        if (remote !== !!queue) throw new Error("Invalid operation for the selected workspace");
        const changesJson = JSON.stringify(changes);
        for (const statement of applyStatements) {
          db.exec({ sql: statement, bind: [spaceId, "working", changesJson] });
        }
        if (queue?.kind === "amend") {
          const { operation } = queue;
          const body = operation.body === undefined ? null : JSON.stringify(operation.body);
          const previousTouched = db.selectValue(
            "SELECT touched FROM pending_operations WHERE space_id = ?1 AND id = ?2 AND sent = 0",
            [spaceId, operation.id],
          );
          const parsedPrevious = typeof previousTouched === "string" ? JSON.parse(previousTouched) as TouchedRecords : undefined;
          db.exec({ sql: sql.amendOperation, bind: [spaceId, operation.id, operation.authoredAt, body] });
          if (db.changes() !== 1) throw new Error("The pending operation can no longer change");
          if (touched) {
            db.exec({ sql: sql.setOperationTouched, bind: [spaceId, operation.id, JSON.stringify(mergeTouched(parsedPrevious, touched))] });
          }
        } else if (queue?.kind === "cancel") {
          db.exec({
            sql: "DELETE FROM pending_operations WHERE space_id = ?1 AND id = ?2 AND sent = 0",
            bind: [spaceId, queue.operationId],
          });
          if (db.changes() !== 1) throw new Error("The pending operation can no longer change");
        } else if (queue?.kind === "append") {
          const { operation } = queue;
          const body = operation.body === undefined ? null : JSON.stringify(operation.body);
          const generatedIds = operation.generatedIds === undefined ? null : JSON.stringify(operation.generatedIds);
          db.exec({ sql: sql.appendOperation, bind: [
            spaceId, operation.id, operation.method, operation.path, operation.authoredAt, body, generatedIds,
          ] });
          if (db.changes() !== 1) throw new Error("Replica has no queue");
          if (touched) {
            db.exec({ sql: sql.setOperationTouched, bind: [spaceId, operation.id, JSON.stringify(touched)] });
          }
          db.exec({ sql: sql.advanceSequence, bind: [spaceId] });
        }
        const nextGeneration = db.selectValue(sql.advanceGeneration, [spaceId, epoch, selection.generation]);
        if (typeof nextGeneration !== "number") throw new Error("Invalid workspace generation");
        return { generation: nextGeneration };
      });
    },

    async executeMutation(
      selection: SQLiteSelection,
      request: LocalRequest & { id?: string; authoredAt: string },
    ): Promise<{ status: number; body: unknown } | "conflict" | "duplicate"> {
      const queueState = db.transaction("DEFERRED", () => {
        if (generation(selection) !== selection.generation) return undefined;
        return {
          pending: db.selectValue("SELECT kind FROM spaces WHERE id = ?", [selection.spaceId]) === "remote"
            ? db.selectObjects(sql.queue, [selection.spaceId]).map(readOperation) : undefined,
        };
      });
      if (!queueState) return "conflict";
      const amends = queueState.pending && amendedRecord(queueState.pending, request);
      let result;
      try {
        result = await handleScopedLocal(createScopedStore(selection), {
          ...request, revision: selection.generation, amends,
        });
      } catch (error) {
        if (error instanceof StaleSelectionError) return "conflict";
        throw error;
      }
      if (result.status >= 400) return { status: result.status, body: result.body };
      const queue = queueState.pending && planQueueUpdate(queueState.pending, request, result);
      const touched = queueState.pending ? touchedRecords(result.changes) : undefined;
      const commit = storage.commitChanges({ selection, changes: result.changes, queue, touched });
      if (typeof commit === "string") return commit;
      return { status: result.status, body: result.body };
    },

    /**
     * Reconciles a remote replica in SQL without building full workspace documents:
     * 1. Apply the server delta (or full snapshot) to `confirmed`.
     * 2. Copy only touched rows from `confirmed` to `working` in pure SQL.
     * 3. Replay remaining pending operations in order via `handleScopedLocal`, updating `touched`.
     */
    async reconcileReplica(
      selection: Omit<SQLiteSelection, "generation">,
      update: Omit<ReplicaUpdate, "removed"> & { removed?: readonly string[] },
    ): Promise<{ applied: boolean; generation: number } | "conflict"> {
      const { spaceId, epoch } = selection;
      const { remote, fromCursor, notice } = update;
      const removed = new Set(update.removed ?? []);
      db.exec("BEGIN IMMEDIATE");
      try {
        const currentGeneration = generation(selection);
        if (typeof currentGeneration !== "number") {
          db.exec("ROLLBACK");
          return "conflict";
        }
        const meta = db.selectObject(
          "SELECT s.account_id, s.account_email, r.cursor, r.notice FROM spaces AS s JOIN replica_state AS r ON r.space_id = s.id WHERE s.id = ?1 AND s.kind = 'remote'",
          [spaceId],
        );
        if (!meta) {
          db.exec("ROLLBACK");
          return "conflict";
        }
        const accountId = String(meta.account_id);
        const accountEmail = String(meta.account_email);
        const currentCursor = Number(meta.cursor);
        if (remote && remote.user.id !== accountId) {
          throw new ReplicaSyncError("login", "Entre com a conta vinculada a este espaço.", { identityChanged: true });
        }
        const cursor = remote?.cursor ?? currentCursor;
        let changes = remote?.changes;
        if (remote && fromCursor !== undefined && fromCursor !== currentCursor
          && (changes || cursor < currentCursor)) {
          if (cursor !== currentCursor) {
            throw new ReplicaSyncError("error", "A cópia local avançou durante a sincronização. Tente novamente.");
          }
          changes = undefined;
        }
        if (cursor === currentCursor && !remote?.workspace && !changes && !removed.size
          && (!remote || remote.user.email === accountEmail)) {
          db.exec("ROLLBACK");
          return { applied: false, generation: currentGeneration };
        }
        if (!remote?.workspace && !changes && cursor !== currentCursor) {
          throw new Error("O servidor retornou uma cópia incompleta.");
        }

        const queueRows = db.selectObjects(
          "SELECT id, method, path, authored_at, body, generated_ids, sent, touched FROM pending_operations WHERE space_id = ?1 ORDER BY sequence",
          [spaceId],
        );

        // Step 1: update `confirmed`.
        if (remote?.workspace) {
          const payload = JSON.stringify(snapshotPayloadForWorkspace(remote.workspace));
          for (const statement of applySnapshotStatements) {
            db.exec({ sql: statement, bind: [spaceId, "confirmed", payload] });
          }
        } else if (changes) {
          const payload = JSON.stringify(changes);
          for (const statement of applySnapshotStatements) {
            db.exec({ sql: statement, bind: [spaceId, "confirmed", payload] });
          }
        }

        // Step 2: reset affected rows in `working` from `confirmed` in pure SQL.
        const copyAll = Boolean(remote?.workspace) || queueRows.some((row) => typeof row.touched !== "string");
        let touchedArg: string;
        if (copyAll) {
          touchedArg = JSON.stringify({ all: true });
        } else {
          let merged: TouchedRecords = changes ? touchedFromSnapshotChanges(changes) : {};
          for (const row of queueRows) {
            merged = mergeTouched(merged, JSON.parse(String(row.touched)) as TouchedRecords);
          }
          touchedArg = JSON.stringify(merged);
        }
        for (const statement of copyTouchedStatements) {
          db.exec({ sql: statement, bind: [spaceId, touchedArg] });
        }

        // Delete acknowledged operations before replaying the remaining queue.
        if (removed.size) {
          db.exec({
            sql: "DELETE FROM pending_operations WHERE space_id = ?1 AND id IN (SELECT value FROM json_each(?2))",
            bind: [spaceId, JSON.stringify([...removed])],
          });
        }

        // Step 3: replay remaining pending operations in order via scoped writes.
        const remaining = queueRows.filter((row) => !removed.has(String(row.id))).map(readOperation);
        const scopedStore = createScopedStore({ spaceId, epoch, generation: currentGeneration }, "working", true);
        for (const operation of remaining) {
          const replay = await handleScopedLocal(scopedStore, {
            ...operation, replay: true, revision: currentGeneration,
          });
          if (replay.status < 400) {
            const changesJson = JSON.stringify(replay.changes);
            for (const statement of applyStatements) {
              db.exec({ sql: statement, bind: [spaceId, "working", changesJson] });
            }
            db.exec({
              sql: sql.setOperationTouched,
              bind: [spaceId, operation.id, JSON.stringify(touchedRecords(replay.changes))],
            });
          } else {
            db.exec({ sql: sql.setOperationTouched, bind: [spaceId, operation.id, "{}"] });
          }
        }

        // Update replica metadata and advance generation.
        const nextNotice = notice ?? (typeof meta.notice === "string" ? meta.notice : null);
        db.exec({
          sql: "UPDATE replica_state SET cursor = ?2, notice = ?3 WHERE space_id = ?1",
          bind: [spaceId, cursor, nextNotice],
        });
        if (remote && remote.user.email !== accountEmail) {
          db.exec({ sql: "UPDATE spaces SET account_email = ?2 WHERE id = ?1", bind: [spaceId, remote.user.email] });
        }
        const nextGeneration = db.selectValue(sql.advanceGeneration, [spaceId, epoch, currentGeneration]);
        if (typeof nextGeneration !== "number") throw new Error("Invalid workspace generation");
        db.exec("COMMIT");
        return { applied: true, generation: nextGeneration };
      } catch (error) {
        try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
        throw error;
      }
    },

    commitTitle({ selection, taskId, revision, title, operation, amend = false }: SQLiteTitleEdit): SQLiteCommit {
      const { spaceId, epoch } = selection;
      return db.transaction("IMMEDIATE", (): SQLiteCommit => {
        const current = generation(selection);
        if (current === undefined) return "conflict";
        const body = operation?.body === undefined ? null : JSON.stringify(operation.body);
        const generatedIds = operation?.generatedIds === undefined ? null : JSON.stringify(operation.generatedIds);
        if (operation && !amend) {
          const existing = db.selectObject(sql.pendingOperation, [spaceId, operation.id]);
          if (existing) {
            if (existing.path !== operation.path || existing.method !== operation.method
              || existing.authored_at !== operation.authoredAt || existing.body !== body
              || existing.generated_ids !== generatedIds) {
              throw new Error("Operation ID reused for a different edit");
            }
            return "duplicate";
          }
        }

        if (current !== selection.generation) return "conflict";
        const remote = db.selectValue("SELECT kind FROM spaces WHERE id = ?", [spaceId]) === "remote";
        if (remote !== !!operation) throw new Error("Invalid operation for the selected workspace");
        const nextRevision = db.selectValue(sql.updateTitle, [spaceId, taskId, revision, title, amend ? 0 : 1]);
        if (typeof nextRevision !== "number") return "conflict";
        if (operation && amend) {
          db.exec({ sql: sql.amendOperation, bind: [spaceId, operation.id, operation.authoredAt, body] });
          if (db.changes() !== 1) throw new Error("The pending operation can no longer change");
        } else if (operation) {
          db.exec({ sql: sql.appendOperation, bind: [
            spaceId, operation.id, operation.method, operation.path, operation.authoredAt, body, generatedIds,
          ] });
          if (db.changes() !== 1) throw new Error("Replica has no queue");
          db.exec({ sql: sql.advanceSequence, bind: [spaceId] });
        }
        const nextGeneration = db.selectValue(sql.advanceGeneration, [spaceId, epoch, selection.generation]);
        if (typeof nextGeneration !== "number") throw new Error("Invalid workspace generation");
        return { generation: nextGeneration, revision: nextRevision };
      });
    },
  };
  return storage;
}
