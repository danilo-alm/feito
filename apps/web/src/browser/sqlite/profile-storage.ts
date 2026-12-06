import type { Database } from "@sqlite.org/sqlite-wasm";
import { snapshotPayloadForWorkspace } from "@feito/core/product/changeset";
import type { Workspace } from "@feito/core/product/local-executor";
import type { Operation, Replica } from "@feito/core/product/replica";
import type { SQLiteSelection } from "@feito/core/product/sqlite-batches";
import type { ImportResult } from "@feito/core/types";
import { type BrowserRecord, type BrowserSummary, type BrowserUpdate, type LocalSpace, type Space } from "../storage";

function splitStatements(script: string) {
  return script.split(/;\s*(?:\n|$)/).map((part) => part.trim()).filter(Boolean);
}

export function createProfileStorage(db: Database, queries: Record<string, string>, origin: string) {
  let searchSnapshot: (SQLiteSelection & { workspace: Workspace }) | undefined;
  const applySnapshotStatements = splitStatements(queries["apply-snapshot.sql"]);
  const readLayerSql = queries["read-layer.sql"];

  function readLayer(spaceId: string, layer: "working" | "confirmed"): Workspace | undefined {
    const json = db.selectValue(readLayerSql, [spaceId, layer]);
    return typeof json === "string" ? JSON.parse(json) as Workspace : undefined;
  }

  function writeLayer(spaceId: string, layer: "working" | "confirmed", workspace: Workspace) {
    const p = workspace.preferences;
    db.exec({
      sql: `INSERT INTO preferences (space_id, layer, timezone, theme, locale, today_layout, upcoming_layout, light_theme, dark_theme, accent, today_timeline)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT (space_id, layer) DO UPDATE SET
              timezone = excluded.timezone, theme = excluded.theme, locale = excluded.locale,
              today_layout = excluded.today_layout, upcoming_layout = excluded.upcoming_layout,
              light_theme = excluded.light_theme, dark_theme = excluded.dark_theme,
              accent = excluded.accent, today_timeline = excluded.today_timeline`,
      bind: [
        spaceId, layer, p.timezone, p.theme, p.locale ?? null, p.todayLayout ?? null,
        p.upcomingLayout ?? null, p.lightTheme ?? null, p.darkTheme ?? null, p.accent ?? null,
        p.todayTimeline === undefined ? null : p.todayTimeline ? 1 : 0,
      ],
    });
    const payload = JSON.stringify(snapshotPayloadForWorkspace(workspace));
    for (const statement of applySnapshotStatements) {
      db.exec({ sql: statement, bind: [spaceId, layer, payload] });
    }
  }

  function read(): BrowserRecord | undefined {
    const row = db.selectObject(`
      SELECT selection.*, spaces.kind, spaces.account_id, spaces.account_email,
        replica_state.cursor, replica_state.notice, replica_state.sync_paused
      FROM selection
      LEFT JOIN spaces ON spaces.id = selection.space_id
      LEFT JOIN replica_state ON replica_state.space_id = selection.space_id
      WHERE selection.id = 1
    `);
    if (!row) return undefined;
    const spaceId = typeof row.space_id === "string" ? row.space_id : undefined;
    const space: Space = row.kind === "remote"
      ? { kind: "account", user: { id: String(row.account_id), email: String(row.account_email) } }
      : row.kind === "local" ? { kind: "local" } : { kind: "none" };
    let data: BrowserRecord["data"];
    if (space.kind === "account" && spaceId && typeof row.cursor === "number") {
      const working = readLayer(spaceId, "working");
      const confirmed = readLayer(spaceId, "confirmed");
      if (working && confirmed) {
        const pending: Operation[] = db.selectObjects(
          "SELECT id, method, path, authored_at, body, generated_ids, sent FROM pending_operations WHERE space_id = ?1 ORDER BY sequence",
          [spaceId],
        ).map((op) => ({
          id: String(op.id), method: String(op.method), path: String(op.path), authoredAt: String(op.authored_at),
          ...(typeof op.body === "string" && { body: JSON.parse(op.body) as unknown }),
          ...(typeof op.generated_ids === "string" && { generatedIds: JSON.parse(op.generated_ids) as string[] }),
          ...(op.sent === 1 && { sent: true as const }),
        }));
        data = {
          user: space.user, cursor: Number(row.cursor), confirmed, working, pending,
          ...(typeof row.notice === "string" && { notice: row.notice }),
          ...(row.sync_paused === 1 && { syncPaused: true }),
        };
      }
    } else if (space.kind === "local" && spaceId) {
      const workspace = readLayer(spaceId, "working");
      if (workspace) {
        const receiptRows = db.selectObjects(
          "SELECT id, binding, result FROM import_receipts WHERE space_id = ?1",
          [spaceId],
        );
        const imports = Object.fromEntries(receiptRows.map((r) => [
          String(r.id), { binding: String(r.binding), result: JSON.parse(String(r.result)) as ImportResult },
        ]));
        data = { workspace, ...(receiptRows.length > 0 && { imports }) };
      }
    }
    return {
      generation: Number(row.generation),
      selection: {
        epoch: String(row.epoch), space, discoverSession: !!row.discover_session,
        revokeSession: typeof row.revoke_session === "string" ? row.revoke_session : undefined,
      },
      data,
    };
  }

  function summary(): (BrowserSummary & { spaceId?: string }) | undefined {
    const row = db.selectObject(`
      SELECT selection.*, spaces.kind, spaces.account_id, spaces.account_email, replica_state.notice,
        EXISTS (SELECT 1 FROM preferences WHERE space_id = selection.space_id AND layer = 'working') AS loaded,
        (SELECT count(*) FROM pending_operations WHERE space_id = selection.space_id) AS pending
      FROM selection LEFT JOIN spaces ON spaces.id = selection.space_id
      LEFT JOIN replica_state ON replica_state.space_id = selection.space_id WHERE selection.id = 1
    `);
    if (searchSnapshot && (row?.generation !== searchSnapshot.generation
      || row?.space_id !== searchSnapshot.spaceId || row?.epoch !== searchSnapshot.epoch)) clearSearch();
    if (!row) return undefined;
    const space: Space = row.kind === "local" ? { kind: "local" } : row.kind === "remote"
      ? { kind: "account", user: { id: String(row.account_id), email: String(row.account_email) } }
      : { kind: "none" };
    return {
      generation: Number(row.generation), spaceId: typeof row.space_id === "string" ? row.space_id : undefined,
      selection: {
        epoch: String(row.epoch), space, discoverSession: !!row.discover_session,
        revokeSession: typeof row.revoke_session === "string" ? row.revoke_session : undefined,
      },
      loaded: !!row.loaded, pending: Number(row.pending),
      notice: typeof row.notice === "string" ? row.notice : undefined,
    };
  }

  function clearSearch() {
    searchSnapshot = undefined;
  }

  function searchWorkspace(selection: SQLiteSelection) {
    if (searchSnapshot?.spaceId === selection.spaceId && searchSnapshot.epoch === selection.epoch
      && searchSnapshot.generation === selection.generation) return searchSnapshot.workspace;
    const current = db.selectValue(
      "SELECT generation FROM selection WHERE id = 1 AND space_id = ?1 AND epoch = ?2",
      [selection.spaceId, selection.epoch],
    );
    if (current !== selection.generation) return;
    const workspace = readLayer(selection.spaceId, "working");
    if (workspace) searchSnapshot = { ...selection, workspace };
    return workspace;
  }

  function localExists() {
    return db.selectValue("SELECT 1 FROM spaces WHERE id = 'local'") === 1;
  }

  return {
    read, summary, searchWorkspace, clearSearch,
    initialize() {
      db.transaction("IMMEDIATE", () => {
        if (db.selectValue("SELECT 1 FROM selection WHERE id = 1") === 1) return;
        db.exec("INSERT INTO selection (id, generation, epoch, discover_session) VALUES (1, 0, '', 1)");
      });
    },
    commit(generation: number, update: BrowserUpdate) {
      const committed = db.transaction("IMMEDIATE", () => {
        const current = db.selectObject(`
          SELECT selection.*, spaces.kind, spaces.account_id, spaces.account_email
          FROM selection LEFT JOIN spaces ON spaces.id = selection.space_id WHERE selection.id = 1
        `);
        if (!current || current.generation !== generation) return false;
        const selected = update.selection;
        const space: Space = selected?.space ?? (current.kind === "local" ? { kind: "local" }
          : current.kind === "remote" ? {
            kind: "account", user: { id: String(current.account_id), email: String(current.account_email) },
          } : { kind: "none" });
        const spaceId = space.kind === "account" ? "account:" + space.user.id
          : space.kind === "local" ? "local" : null;
        const localData = space.kind === "local" && update.data ? update.data as LocalSpace
          : update.localIfMissing && !localExists() ? update.localIfMissing : undefined;

        if (update.deleteAccount) {
          const delId = "account:" + update.deleteAccount;
          db.exec({
            sql: `UPDATE selection SET
                    space_id = CASE WHEN space_id = ?1 THEN NULL ELSE space_id END,
                    current_server_id = CASE WHEN current_server_id = ?1 THEN NULL ELSE current_server_id END
                  WHERE id = 1`,
            bind: [delId],
          });
          db.exec({ sql: "DELETE FROM spaces WHERE id = ?1", bind: [delId] });
        }

        if (localData) {
          db.exec("INSERT OR IGNORE INTO spaces (id, kind) VALUES ('local', 'local')");
          writeLayer("local", "working", localData.workspace);
          if (localData.imports !== undefined) {
            db.exec("DELETE FROM import_receipts WHERE space_id = 'local'");
            for (const [id, receipt] of Object.entries(localData.imports)) {
              db.exec({
                sql: "INSERT INTO import_receipts (space_id, id, binding, result) VALUES ('local', ?1, ?2, ?3)",
                bind: [id, receipt.binding, JSON.stringify(receipt.result)],
              });
            }
          }
        }

        if (space.kind === "account" && spaceId && (update.data || selected)) {
          db.exec({
            sql: `INSERT INTO spaces (id, kind, origin, account_id, account_email)
                  VALUES (?1, 'remote', ?2, ?3, ?4)
                  ON CONFLICT (id) DO UPDATE SET origin = excluded.origin, account_email = excluded.account_email`,
            bind: [spaceId, origin, space.user.id, space.user.email],
          });
          if (update.data) {
            const rep = update.data as Replica;
            db.exec({
              sql: `INSERT INTO replica_state (space_id, cursor, notice, next_sequence, sync_paused)
                    VALUES (?1, ?2, ?3, ?4, ?5)
                    ON CONFLICT (space_id) DO UPDATE SET
                      cursor = excluded.cursor, notice = excluded.notice,
                      next_sequence = excluded.next_sequence, sync_paused = excluded.sync_paused`,
              bind: [spaceId, rep.cursor, rep.notice ?? null, rep.pending.length + 1, rep.syncPaused ? 1 : 0],
            });
            writeLayer(spaceId, "confirmed", rep.confirmed);
            writeLayer(spaceId, "working", rep.working);
            db.exec({ sql: "DELETE FROM pending_operations WHERE space_id = ?1", bind: [spaceId] });
            rep.pending.forEach((op, index) => {
              db.exec({
                sql: `INSERT INTO pending_operations (space_id, sequence, id, method, path, authored_at, body, generated_ids, sent)
                      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
                bind: [
                  spaceId, index + 1, op.id, op.method, op.path, op.authoredAt,
                  op.body === undefined ? null : JSON.stringify(op.body),
                  op.generatedIds === undefined ? null : JSON.stringify(op.generatedIds),
                  op.sent ? 1 : 0,
                ],
              });
            });
          }
        }

        const nextEpoch = selected ? selected.epoch : String(current.epoch);
        const nextDiscover = selected ? (selected.discoverSession ? 1 : 0) : Number(current.discover_session);
        const nextRevoke = selected ? (selected.revokeSession ?? null) : (current.revoke_session ?? null);
        db.exec({
          sql: "UPDATE selection SET generation = ?1, space_id = ?2, epoch = ?3, discover_session = ?4, revoke_session = ?5 WHERE id = 1",
          bind: [generation + 1, spaceId, nextEpoch, nextDiscover, nextRevoke],
        });
        return true;
      });
      if (committed) clearSearch();
      return committed;
    },
  };
}
