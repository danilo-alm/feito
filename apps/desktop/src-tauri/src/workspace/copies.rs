//! Copies of server attachments. Each account has its own rows, folder and key. One limit covers
//! the whole computer, and files the server does not have yet are never discarded to fit it.
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Row, Transaction, TransactionBehavior};
use serde::Deserialize;
use serde_json::json;
use tauri::ipc::{InvokeResponseBody, Request, Response};

use super::attachments::{blocking, decoded_header, valid_thumbnail, INVALID, WRITE_ERROR};
use super::*;
use crate::server::{is_uuid, raw_body, MAX_ATTACHMENT_BYTES};

const DEFAULT_LIMIT: u64 = 2 * 1024 * 1024 * 1024;
/// `listed` only has the metadata, `pending` still has to reach the server.
pub(super) const TABLES: &str = "CREATE TABLE IF NOT EXISTS attachment_copies (
    space_id TEXT NOT NULL,
    id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    document TEXT NOT NULL CHECK (json_valid(document)),
    size INTEGER NOT NULL CHECK (size >= 0),
    state TEXT NOT NULL CHECK (state IN ('listed', 'stored', 'pending')),
    error TEXT,
    used_at INTEGER NOT NULL,
    PRIMARY KEY (space_id, id)
) STRICT, WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS attachment_options (
    -- The limit of the computer has an empty space.
    space_id TEXT PRIMARY KEY,
    value INTEGER NOT NULL CHECK (value >= 0)
) STRICT, WITHOUT ROWID;";

type Removed = Vec<(String, String)>;

#[derive(Debug, PartialEq, Serialize)]
pub struct Copy {
    attachment: Value,
    stored: bool,
    pending: bool,
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum CopyAction {
    /// What is known about a task, for use without a connection.
    List {
        space_id: String,
        task_id: String,
    },
    /// Follows the list the server just answered and keeps what is still to be sent.
    Reconcile {
        space_id: String,
        task_id: String,
        attachments: Vec<Value>,
    },
    Find {
        space_id: String,
        id: String,
    },
    Pending {
        space_id: String,
    },
    /// Ends an upload. Answers `false` when the file was deleted here in the meantime.
    Settle {
        space_id: String,
        id: String,
        error: Option<String>,
    },
    /// Keeps the first thumbnail of a known attachment.
    SetThumbnail {
        space_id: String,
        id: String,
        thumbnail: String,
    },
    DiscardPending {
        space_id: String,
        id: String,
    },
    Remove {
        space_id: String,
        id: String,
    },
    Clear {
        space_id: String,
    },
    SetKeep {
        space_id: String,
        keep: bool,
    },
    SetLimit {
        bytes: u64,
    },
    Usage,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as i64)
}

fn pair(row: &Row) -> rusqlite::Result<(String, String)> {
    Ok((row.get(0)?, row.get(1)?))
}

fn copy(row: &Row) -> rusqlite::Result<Copy> {
    let document: String = row.get(0)?;
    let state: String = row.get(1)?;
    Ok(Copy {
        // Only valid JSON enters the column.
        attachment: serde_json::from_str(&document).unwrap_or_default(),
        stored: state != "listed",
        pending: state == "pending",
        error: row.get(2)?,
    })
}

/// Drops what belonged to a deleted task or to an account removed from this computer.
pub(super) fn forget_tasks(
    tx: &Transaction,
    space_id: &str,
    task_ids_json: &str,
) -> rusqlite::Result<Removed> {
    tx.prepare(
        "DELETE FROM attachment_copies
         WHERE space_id = ?1 AND task_id IN (SELECT value FROM json_each(?2))
         RETURNING space_id, id",
    )?
    .query_map(params![space_id, task_ids_json], pair)?
    .collect()
}

pub(super) fn forget_missing_tasks(tx: &Transaction) -> rusqlite::Result<Removed> {
    tx.execute(
        "DELETE FROM attachment_options WHERE space_id <> ''
         AND NOT EXISTS (SELECT 1 FROM spaces WHERE spaces.id = attachment_options.space_id)",
        [],
    )?;
    tx.prepare(
        "DELETE FROM attachment_copies
         WHERE NOT EXISTS (
             SELECT 1 FROM tasks
             WHERE tasks.space_id = attachment_copies.space_id
               AND tasks.layer = 'working' AND tasks.id = attachment_copies.task_id
         )
         RETURNING space_id, id",
    )?
    .query_map([], pair)?
    .collect()
}

fn option(tx: &Transaction, space_id: &str) -> rusqlite::Result<Option<u64>> {
    tx.query_row(
        "SELECT value FROM attachment_options WHERE space_id = ?1",
        [space_id],
        |row| row.get(0),
    )
    .optional()
}

fn set_option(tx: &Transaction, space_id: &str, value: u64) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO attachment_options (space_id, value) VALUES (?1, ?2)
         ON CONFLICT (space_id) DO UPDATE SET value = excluded.value",
        params![space_id, value],
    )?;
    Ok(())
}

fn limit(tx: &Transaction) -> rusqlite::Result<u64> {
    Ok(option(tx, "")?.unwrap_or(DEFAULT_LIMIT))
}

fn keeps(tx: &Transaction, space_id: &str) -> rusqlite::Result<bool> {
    Ok(option(tx, space_id)? != Some(0))
}

fn clear(tx: &Transaction, space_id: &str) -> rusqlite::Result<Removed> {
    tx.prepare(
        "UPDATE attachment_copies SET state = 'listed'
         WHERE space_id = ?1 AND state = 'stored' RETURNING space_id, id",
    )?
    .query_map([space_id], pair)?
    .collect()
}

/// Discards the copies unopened for the longest until the rest fits the limit.
fn evict(tx: &Transaction) -> rusqlite::Result<Removed> {
    tx.prepare(
        "UPDATE attachment_copies SET state = 'listed'
         WHERE (space_id, id) IN (
             SELECT space_id, id FROM (
                 SELECT space_id, id, sum(size) OVER (
                     ORDER BY used_at DESC, space_id, id ROWS UNBOUNDED PRECEDING
                 ) AS total
                 FROM attachment_copies WHERE state = 'stored'
             ) WHERE total > ?1
         )
         RETURNING space_id, id",
    )?
    .query_map([limit(tx)?], pair)?
    .collect()
}

struct Metadata {
    id: String,
    task_id: String,
    size: u64,
}

fn metadata(attachment: &Value) -> StoreResult<Metadata> {
    let text = |name: &str| attachment[name].as_str().ok_or(INVALID);
    let id = text("id")?;
    if !is_uuid(id) {
        return Err(INVALID);
    }
    Ok(Metadata {
        id: id.into(),
        task_id: text("taskId")?.into(),
        size: attachment["size"].as_u64().ok_or(INVALID)?,
    })
}

fn has_task(tx: &Transaction, space_id: &str, task_id: &str) -> rusqlite::Result<bool> {
    tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM tasks
         WHERE space_id = ?1 AND layer = 'working' AND id = ?2)",
        [space_id, task_id],
        |row| row.get(0),
    )
}

fn reconcile(
    tx: &Transaction,
    space_id: &str,
    task_id: &str,
    attachments: &[Value],
) -> StoreResult<Removed> {
    let failed = |_| STORE_ERROR;
    let ids = attachments
        .iter()
        .map(|attachment| metadata(attachment).map(|metadata| metadata.id))
        .collect::<StoreResult<Vec<_>>>()?;
    let removed = tx
        .prepare(
            "DELETE FROM attachment_copies
             WHERE space_id = ?1 AND task_id = ?2 AND state <> 'pending'
               AND id NOT IN (SELECT value FROM json_each(?3))
             RETURNING space_id, id",
        )
        .and_then(|mut query| {
            query
                .query_map([space_id, task_id, &json!(ids).to_string()], pair)?
                .collect()
        })
        .map_err(failed)?;
    if !has_task(tx, space_id, task_id).map_err(failed)? {
        return Ok(removed);
    }
    for attachment in attachments {
        let Metadata { id, size, .. } = metadata(attachment)?;
        // A pending file in the list arrived even though its answer was lost.
        tx.execute(
            "INSERT INTO attachment_copies (space_id, id, task_id, document, size, state, used_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'listed', ?6)
             ON CONFLICT (space_id, id) DO UPDATE SET
                 document = excluded.document, error = NULL,
                 state = CASE state WHEN 'pending' THEN 'stored' ELSE state END",
            params![space_id, id, task_id, attachment.to_string(), size, now()],
        )
        .map_err(failed)?;
    }
    Ok(removed)
}

impl WorkspaceStore {
    fn free_bytes(&self) -> Option<u64> {
        fs4::available_space(&self.directory).ok()
    }

    fn list(tx: &Transaction, space_id: &str, task_id: &str) -> rusqlite::Result<Vec<Copy>> {
        tx.prepare(
            "SELECT document, state, error FROM attachment_copies
             WHERE space_id = ?1 AND task_id = ?2
             ORDER BY document ->> '$.createdAt', id",
        )?
        .query_map([space_id, task_id], copy)?
        .collect()
    }

    fn usage(&self, tx: &Transaction) -> rusqlite::Result<Value> {
        let spaces = tx
            .prepare(
                "SELECT spaces.id,
                     coalesce(sum(size) FILTER (WHERE state <> 'listed'), 0),
                     count(*) FILTER (WHERE state = 'pending')
                 FROM spaces LEFT JOIN attachment_copies ON space_id = spaces.id
                 WHERE kind = 'remote' GROUP BY spaces.id",
            )?
            .query_map([], |row| {
                let id: String = row.get(0)?;
                let keep = keeps(tx, &id)?;
                Ok(json!({
                    "spaceId": id, "bytes": row.get::<_, u64>(1)?,
                    "pending": row.get::<_, u64>(2)?, "keep": keep,
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let local: u64 = tx.query_row(
            "SELECT coalesce(sum(size), 0) FROM native_attachments",
            [],
            |row| row.get(0),
        )?;
        Ok(json!({
            "limit": limit(tx)?, "free": self.free_bytes(), "local": local, "spaces": spaces,
        }))
    }

    fn run_copy_action(
        &self,
        action: CopyAction,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Value> {
        let failed = |_| STORE_ERROR;
        let mut db = self.open_relational(load_key)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(failed)?;
        let mut removed = Vec::new();
        let delete = |condition: &str, space_id: &str, id: &str| -> StoreResult<Removed> {
            tx.prepare(&format!(
                "DELETE FROM attachment_copies WHERE space_id = ?1 AND id = ?2 {condition}
                 RETURNING space_id, id"
            ))
            .and_then(|mut query| query.query_map([space_id, id], pair)?.collect())
            .map_err(failed)
        };
        let result = match action {
            CopyAction::List { space_id, task_id } => {
                json!(Self::list(&tx, &space_id, &task_id).map_err(failed)?)
            }
            CopyAction::Reconcile {
                space_id,
                task_id,
                attachments,
            } => {
                removed = reconcile(&tx, &space_id, &task_id, &attachments)?;
                removed.extend(evict(&tx).map_err(failed)?);
                json!(Self::list(&tx, &space_id, &task_id).map_err(failed)?)
            }
            CopyAction::Find { space_id, id } => {
                let found = tx
                    .query_row(
                        "SELECT document, state, error FROM attachment_copies
                         WHERE space_id = ?1 AND id = ?2",
                        [&space_id, &id],
                        copy,
                    )
                    .optional()
                    .map_err(failed)?;
                json!(found)
            }
            CopyAction::Pending { space_id } => {
                let pending = tx
                    .prepare(
                        "SELECT document, state, error FROM attachment_copies
                         WHERE space_id = ?1 AND state = 'pending' ORDER BY used_at, id",
                    )
                    .and_then(|mut query| {
                        query
                            .query_map([&space_id], copy)?
                            .collect::<Result<Vec<_>, _>>()
                    })
                    .map_err(failed)?;
                json!(pending)
            }
            CopyAction::Settle {
                space_id,
                id,
                error,
            } => {
                let found = tx
                    .execute(
                        "UPDATE attachment_copies SET error = ?3,
                             state = CASE WHEN ?3 IS NULL AND state = 'pending'
                                 THEN 'stored' ELSE state END
                         WHERE space_id = ?1 AND id = ?2",
                        params![space_id, id, error],
                    )
                    .map_err(failed)?;
                if !keeps(&tx, &space_id).map_err(failed)? {
                    removed = clear(&tx, &space_id).map_err(failed)?;
                }
                removed.extend(evict(&tx).map_err(failed)?);
                json!(found == 1)
            }
            CopyAction::SetThumbnail {
                space_id,
                id,
                thumbnail,
            } => {
                if !valid_thumbnail(&thumbnail) {
                    return Err(INVALID);
                }
                let found = tx
                    .query_row(
                        "UPDATE attachment_copies SET document = json_set(
                             document, '$.thumbnail', coalesce(document ->> '$.thumbnail', ?3))
                         WHERE space_id = ?1 AND id = ?2
                         RETURNING document, state, error",
                        [&space_id, &id, &thumbnail],
                        copy,
                    )
                    .optional()
                    .map_err(failed)?;
                json!(found)
            }
            CopyAction::DiscardPending { space_id, id } => {
                removed = delete("AND state = 'pending'", &space_id, &id)?;
                json!(!removed.is_empty())
            }
            CopyAction::Remove { space_id, id } => {
                removed = delete("", &space_id, &id)?;
                Value::Null
            }
            CopyAction::Clear { space_id } => {
                removed = clear(&tx, &space_id).map_err(failed)?;
                Value::Null
            }
            CopyAction::SetKeep { space_id, keep } => {
                set_option(&tx, &space_id, keep.into()).map_err(failed)?;
                if !keep {
                    removed = clear(&tx, &space_id).map_err(failed)?;
                }
                Value::Null
            }
            CopyAction::SetLimit { bytes } => {
                set_option(&tx, "", bytes).map_err(failed)?;
                removed = evict(&tx).map_err(failed)?;
                Value::Null
            }
            CopyAction::Usage => self.usage(&tx).map_err(failed)?,
        };
        tx.commit().map_err(failed)?;
        self.remove_attachment_files(&removed);
        Ok(result)
    }

    /// Keeps the bytes of an attachment. Answers `false` when the limit or the account refuses
    /// the copy. A pending file is always kept. The thumbnail already known stays.
    fn save_copy(
        &self,
        space_id: &str,
        attachment: &Value,
        pending: bool,
        contents: Vec<u8>,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<bool> {
        let failed = |_| STORE_ERROR;
        let Metadata { id, task_id, size } = metadata(attachment)?;
        if contents.len() as u64 != size {
            return Err(INVALID);
        }
        let mut db = self.open_relational(&load_key)?;
        if !pending {
            let tx = db.transaction().map_err(failed)?;
            if !keeps(&tx, space_id).map_err(failed)? || size > limit(&tx).map_err(failed)? {
                return Ok(false);
            }
        }
        let path = self.attachment_path(space_id, &id);
        let file = self.write_sealed(&path, space_id, &id, contents, &load_key)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(failed)?;
        if !has_task(&tx, space_id, &task_id).map_err(failed)? {
            return Ok(false);
        }
        tx.execute(
            "INSERT INTO attachment_copies (space_id, id, task_id, document, size, state, used_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT (space_id, id) DO UPDATE SET document = json_set(
                     excluded.document, '$.thumbnail', document ->> '$.thumbnail'),
                 size = excluded.size, state = excluded.state, used_at = excluded.used_at,
                 error = NULL",
            params![
                space_id,
                id,
                task_id,
                attachment.to_string(),
                size,
                if pending { "pending" } else { "stored" },
                now()
            ],
        )
        .map_err(failed)?;
        file.persist(&path).map_err(|_| WRITE_ERROR)?;
        let removed = evict(&tx).map_err(failed)?;
        tx.commit().map_err(failed)?;
        self.remove_attachment_files(&removed);
        Ok(true)
    }

    fn open_copy(
        &self,
        space_id: &str,
        id: &str,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Option<Vec<u8>>> {
        let db = self.open_relational(&load_key)?;
        let record: Option<(u64, bool)> = db
            .query_row(
                "SELECT size, state = 'pending' FROM attachment_copies
                 WHERE space_id = ?1 AND id = ?2 AND state <> 'listed'",
                [space_id, id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| STORE_ERROR)?;
        let Some((size, pending)) = record else {
            return Ok(None);
        };
        match self.read_sealed(space_id, id, size, &load_key) {
            Ok(contents) => {
                if !pending {
                    db.execute(
                        "UPDATE attachment_copies SET used_at = ?3 WHERE space_id = ?1 AND id = ?2",
                        params![space_id, id, now()],
                    )
                    .map_err(|_| STORE_ERROR)?;
                }
                Ok(Some(contents))
            }
            Err(error) if pending => Err(error),
            // The server still has the original of a damaged copy.
            Err(_) => {
                db.execute(
                    "UPDATE attachment_copies SET state = 'listed'
                     WHERE space_id = ?1 AND id = ?2 AND state = 'stored'",
                    [space_id, id],
                )
                .map_err(|_| STORE_ERROR)?;
                Ok(None)
            }
        }
    }
}

#[tauri::command]
pub async fn attachment_copies(
    store: State<'_, WorkspaceStore>,
    request: CopyAction,
) -> Result<Value, String> {
    blocking(&store, move |store| {
        store.run_copy_action(request, |can_create| store.storage_key(can_create))
    })
    .await
}

#[tauri::command]
pub async fn save_attachment_copy(
    store: State<'_, WorkspaceStore>,
    request: Request<'_>,
) -> Result<bool, String> {
    let space_id = decoded_header(&request, "x-space-id").ok_or(INVALID)?;
    let attachment: Value = decoded_header(&request, "x-attachment")
        .and_then(|json| serde_json::from_str(&json).ok())
        .ok_or(INVALID)?;
    let pending = request.headers().contains_key("x-pending");
    let contents = raw_body(request.body()).ok_or(INVALID)?;
    if contents.len() > MAX_ATTACHMENT_BYTES {
        return Err(INVALID.into());
    }
    blocking(&store, move |store| {
        store.save_copy(&space_id, &attachment, pending, contents, |can_create| {
            store.storage_key(can_create)
        })
    })
    .await
}

/// Answers with the file bytes, or with `null` when the file is not on this computer.
#[tauri::command]
pub async fn read_attachment_copy(
    store: State<'_, WorkspaceStore>,
    space_id: String,
    id: String,
) -> Result<Response, String> {
    if !is_uuid(&id) {
        return Err(INVALID.into());
    }
    let contents = blocking(&store, move |store| {
        store.open_copy(&space_id, &id, |can_create| store.storage_key(can_create))
    })
    .await?;
    Ok(Response::new(match contents {
        Some(contents) => InvokeResponseBody::Raw(contents),
        None => InvokeResponseBody::Json("null".into()),
    }))
}

#[cfg(test)]
mod tests {
    use super::super::attachments::tests::{document, key, FIRST, SECOND};
    use super::*;

    const THIRD: &str = "0b6b7e0c-6f0e-4e59-9f0b-2a5f3f0f7a03";
    const HOME: &str = "remote:https://casa.example:ana";
    const TEAM: &str = "remote:https://equipe.example:ana";

    fn store() -> (tempfile::TempDir, WorkspaceStore) {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(directory.path().into(), "app.feito.copies.test".into());
        let workspace = document(&["task"])["local"].take();
        let snap = scoped::snapshot_for_workspace(workspace);
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: None,
                    snapshot: None,
                },
                key,
            )
            .unwrap();
        store
            .write_space_relational(
                Some(1),
                scoped::SpaceWrite::ConnectServer {
                    id: HOME.into(),
                    origin: "https://casa.example".into(),
                    user_id: "ana".into(),
                    email: "ana@feito.example".into(),
                    cursor: 1,
                    snapshot: Some(snap.clone()),
                    remove_origin: None,
                },
                key,
            )
            .unwrap();
        store
            .write_space_relational(
                Some(2),
                scoped::SpaceWrite::ConnectServer {
                    id: TEAM.into(),
                    origin: "https://equipe.example".into(),
                    user_id: "ana".into(),
                    email: "ana@feito.example".into(),
                    cursor: 1,
                    snapshot: Some(snap),
                    remove_origin: None,
                },
                key,
            )
            .unwrap();
        (directory, store)
    }

    fn attachment(id: &str, size: usize) -> Value {
        json!({ "id": id, "taskId": "task", "size": size, "createdAt": id })
    }

    fn run(store: &WorkspaceStore, action: Value) -> Value {
        let action = serde_json::from_value(action).unwrap();
        store.run_copy_action(action, key).unwrap()
    }

    fn save(store: &WorkspaceStore, space: &str, id: &str, size: usize, pending: bool) -> bool {
        // The order of use must not depend on the clock resolution.
        std::thread::sleep(Duration::from_millis(2));
        store
            .save_copy(space, &attachment(id, size), pending, vec![1; size], key)
            .unwrap()
    }

    fn open(store: &WorkspaceStore, space: &str, id: &str) -> Option<Vec<u8>> {
        std::thread::sleep(Duration::from_millis(2));
        store.open_copy(space, id, key).unwrap()
    }

    fn space(store: &WorkspaceStore, id: &str) -> (u64, u64, bool) {
        let usage = run(store, json!({ "action": "usage" }));
        let spaces = usage["spaces"].as_array().unwrap();
        let space = spaces.iter().find(|space| space["spaceId"] == id).unwrap();
        (
            space["bytes"].as_u64().unwrap(),
            space["pending"].as_u64().unwrap(),
            space["keep"].as_bool().unwrap(),
        )
    }

    #[test]
    fn shares_one_limit_and_discards_the_copies_unopened_for_the_longest() {
        let (_directory, store) = store();
        let limit = |bytes: u64| json!({ "action": "setLimit", "bytes": bytes });
        assert_eq!(
            run(&store, json!({ "action": "usage" }))["limit"],
            DEFAULT_LIMIT
        );
        run(&store, limit(100));
        assert!(save(&store, HOME, FIRST, 40, false));
        assert!(save(&store, TEAM, SECOND, 40, false));
        assert!(open(&store, HOME, FIRST).is_some());

        assert!(save(&store, HOME, THIRD, 40, false));
        assert_eq!(open(&store, TEAM, SECOND), None);
        assert!(!store.attachment_path(TEAM, SECOND).exists());
        assert_eq!(open(&store, HOME, FIRST), Some(vec![1; 40]));
        assert_eq!(space(&store, HOME), (80, 0, true));
        // A file larger than the limit would push out everything else.
        assert!(!save(&store, TEAM, SECOND, 101, false));
        assert_eq!(space(&store, HOME), (80, 0, true));

        run(&store, limit(50));
        assert_eq!(open(&store, HOME, THIRD), None);
        assert!(open(&store, HOME, FIRST).is_some());
        run(&store, limit(0));
        assert_eq!(space(&store, HOME), (0, 0, true));
    }

    #[test]
    fn never_discards_a_file_the_server_does_not_have() {
        let (_directory, store) = store();
        run(&store, json!({ "action": "setLimit", "bytes": 0 }));
        assert!(save(&store, HOME, FIRST, 40, true));
        run(&store, json!({ "action": "clear", "spaceId": HOME }));
        run(
            &store,
            json!({ "action": "setKeep", "spaceId": HOME, "keep": false }),
        );
        // A list read before the upload does not have it either.
        let reconcile = |attachments: Value| {
            json!({
                "action": "reconcile", "spaceId": HOME, "taskId": "task",
                "attachments": attachments,
            })
        };
        let listed = run(&store, reconcile(json!([])));
        assert_eq!(listed[0]["pending"], true);
        assert_eq!(open(&store, HOME, FIRST), Some(vec![1; 40]));
        assert_eq!(space(&store, HOME), (40, 1, false));

        let settle = |error: Value| json!({ "action": "settle", "spaceId": HOME, "id": FIRST, "error": error });
        assert_eq!(run(&store, settle(json!("Recusado."))), true);
        assert_eq!(space(&store, HOME), (40, 1, false));
        let pending = run(&store, json!({ "action": "pending", "spaceId": HOME }));
        assert_eq!(pending[0]["error"], "Recusado.");

        // Once sent, the account setting applies.
        assert_eq!(run(&store, settle(Value::Null)), true);
        assert_eq!(space(&store, HOME), (0, 0, false));
        assert_eq!(open(&store, HOME, FIRST), None);
        run(
            &store,
            json!({ "action": "remove", "spaceId": HOME, "id": FIRST }),
        );
        assert_eq!(run(&store, settle(Value::Null)), false);
    }

    #[test]
    fn follows_the_server_list_and_accepts_a_lost_upload_answer() {
        let (_directory, store) = store();
        save(&store, HOME, FIRST, 4, false);
        save(&store, HOME, SECOND, 4, true);
        let listed = run(
            &store,
            json!({
                "action": "reconcile", "spaceId": HOME, "taskId": "task",
                "attachments": [attachment(SECOND, 4), attachment(THIRD, 9)],
            }),
        );
        let states: Vec<_> = listed
            .as_array()
            .unwrap()
            .iter()
            .map(|copy| {
                (
                    copy["attachment"]["id"].as_str().unwrap(),
                    copy["stored"].as_bool().unwrap(),
                    copy["pending"].as_bool().unwrap(),
                )
            })
            .collect();
        assert_eq!(states, [(SECOND, true, false), (THIRD, false, false)]);
        assert!(!store.attachment_path(HOME, FIRST).exists());
        assert_eq!(
            run(
                &store,
                json!({ "action": "list", "spaceId": HOME, "taskId": "task" })
            ),
            listed
        );
        assert_eq!(
            run(
                &store,
                json!({ "action": "list", "spaceId": TEAM, "taskId": "task" })
            ),
            json!([])
        );
    }

    #[test]
    fn keeps_the_first_thumbnail_when_the_file_is_saved_again() {
        let (_directory, store) = store();
        let set = |id: &str, thumbnail: &str| json!({ "action": "setThumbnail", "spaceId": HOME, "id": id, "thumbnail": thumbnail });
        save(&store, HOME, FIRST, 4, true);
        run(&store, set(FIRST, "/9j/AAAA"));
        save(&store, HOME, FIRST, 4, false);
        let copy = run(&store, set(FIRST, "/9j/BBBB"));
        assert_eq!(copy["attachment"]["thumbnail"], "/9j/AAAA");
        assert_eq!(copy["attachment"]["size"], 4);
        assert_eq!(run(&store, set(SECOND, "/9j/AAAA")), Value::Null);
        let invalid = serde_json::from_value(set(FIRST, "texto")).unwrap();
        assert_eq!(store.run_copy_action(invalid, key), Err(INVALID));
    }

    #[test]
    fn turns_a_damaged_copy_into_a_new_download() {
        let (_directory, store) = store();
        save(&store, HOME, FIRST, 4, false);
        fs::write(store.attachment_path(HOME, FIRST), b"danificado").unwrap();
        assert_eq!(open(&store, HOME, FIRST), None);
        assert_eq!(space(&store, HOME), (0, 0, true));
        assert!(save(&store, HOME, FIRST, 4, false));
        assert!(open(&store, HOME, FIRST).is_some());
    }

    #[test]
    fn removes_everything_of_an_account_taken_off_the_computer() {
        let (_directory, store) = store();
        save(&store, HOME, FIRST, 4, true);
        save(&store, TEAM, FIRST, 4, false);
        run(
            &store,
            json!({ "action": "setKeep", "spaceId": TEAM, "keep": true }),
        );
        store
            .write_space_relational(
                Some(3),
                scoped::SpaceWrite::RemoveServer {
                    origin: "https://equipe.example".into(),
                },
                key,
            )
            .unwrap();
        assert!(!store.attachment_path(TEAM, FIRST).exists());
        store.clean_attachments(key).unwrap();
        assert!(open(&store, HOME, FIRST).is_some());
        let usage = run(&store, json!({ "action": "usage" }));
        assert_eq!(usage["spaces"].as_array().unwrap().len(), 1);
        assert!(usage["free"].as_u64().is_some());
    }
}
