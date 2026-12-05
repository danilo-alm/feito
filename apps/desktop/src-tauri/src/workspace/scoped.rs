use super::{attachments, copies, title::Selection};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

macro_rules! query {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../../packages/core/sqlite/queries/",
            $name,
            ".sql"
        ))
    };
}

const LOAD_SCOPE: &str = query!("load-scope");
const APPLY_CHANGES: &str = query!("apply-changes");
const APPLY_SNAPSHOT: &str = query!("apply-snapshot");
const COPY_TOUCHED: &str = query!("copy-touched");
const COMMENT_CONTEXT: &str = query!("comment-context");
const TASK_COMMENTS: &str = query!("task-comments");
const FOCUS_SESSIONS: &str = query!("focus-sessions");
const CHECK_SELECTION: &str = query!("check-selection");
const PENDING_OPERATION: &str = query!("pending-operation");
const APPEND_OPERATION: &str = query!("append-operation");
const AMEND_OPERATION: &str = query!("amend-operation");
const SET_OPERATION_TOUCHED: &str = query!("set-operation-touched");
const ADVANCE_SEQUENCE: &str = query!("advance-sequence");
const ADVANCE_GENERATION: &str = query!("advance-generation");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScopeRequest {
    pub selection: Selection,
    pub layer: Option<String>,
    pub query: ScopeQuery,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ScopeQuery {
    Scope {
        scope: Value,
    },
    Revision {
        collection: String,
        id: String,
    },
    Me,
    Preferences,
    TaskComments {
        #[serde(rename = "taskId")]
        task_id: String,
    },
    CommentContext {
        #[serde(rename = "taskId")]
        task_id: Option<String>,
        #[serde(rename = "commentId")]
        comment_id: Option<String>,
    },
    FocusSessions,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Operation {
    pub id: String,
    pub method: String,
    pub path: String,
    pub authored_at: String,
    pub body: Option<Value>,
    pub generated_ids: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum QueueUpdate {
    Append {
        operation: Operation,
    },
    Amend {
        operation: Operation,
    },
    Cancel {
        #[serde(rename = "operationId")]
        operation_id: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangesCommit {
    pub selection: Selection,
    pub changes: Value,
    pub queue: Option<QueueUpdate>,
    pub touched: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReconcileRequest {
    pub selection: Selection,
    pub snapshot: Option<Value>,
    pub touched: Option<Value>,
    #[serde(default)]
    pub removed: Vec<String>,
    pub cursor: i64,
    pub notice: Option<String>,
    pub email: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReplayCommit {
    pub selection: Selection,
    pub operation_id: String,
    pub changes: Option<Value>,
    pub touched: Value,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(untagged)]
pub enum CommitOutcome {
    Applied { generation: i64 },
    Conflict(&'static str),
    Duplicate(&'static str),
}

fn split_statements(script: &str) -> impl Iterator<Item = &str> {
    script
        .split(";\n")
        .map(str::trim)
        .filter(|statement| !statement.is_empty())
}

fn generation(db: &Connection, selection: &Selection) -> rusqlite::Result<Option<i64>> {
    db.query_row(
        CHECK_SELECTION,
        params![selection.space_id, selection.epoch],
        |row| row.get(0),
    )
    .optional()
}

fn read_preferences_json(
    db: &Connection,
    space_id: &str,
    layer: &str,
) -> rusqlite::Result<Option<Value>> {
    let raw: Option<String> = db
        .query_row(
            "SELECT json_patch(
                json_object('theme', theme, 'timezone', timezone),
                json_object('locale', locale, 'todayLayout', today_layout, 'upcomingLayout', upcoming_layout,
                    'lightTheme', light_theme, 'darkTheme', dark_theme, 'accent', accent,
                    'todayTimeline', CASE today_timeline WHEN 1 THEN json('true') WHEN 0 THEN json('false') END)
             ) FROM preferences WHERE space_id = ?1 AND layer = ?2",
            params![space_id, layer],
            |row| row.get(0),
        )
        .optional()?;
    raw.map(|text| serde_json::from_str(&text).map_err(|_| rusqlite::Error::InvalidQuery))
        .transpose()
}

pub fn read_scope(db: &Connection, request: ScopeRequest) -> rusqlite::Result<Option<Value>> {
    let selection = &request.selection;
    if generation(db, selection)? != Some(selection.generation) {
        return Ok(None);
    }
    let layer = request.layer.as_deref().unwrap_or("working");
    if layer != "working" && layer != "confirmed" {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let space = &selection.space_id;
    let value = match request.query {
        ScopeQuery::Scope { scope } => {
            let raw: Option<String> = db
                .query_row(
                    LOAD_SCOPE,
                    params![space, layer, scope.to_string()],
                    |row| row.get(0),
                )
                .optional()?;
            match raw {
                Some(text) => {
                    serde_json::from_str(&text).map_err(|_| rusqlite::Error::InvalidQuery)?
                }
                None => return Ok(None),
            }
        }
        ScopeQuery::Revision { collection, id } => {
            let table = match collection.as_str() {
                "tasks" => "tasks",
                "projects" => "projects",
                "sections" => "sections",
                "labels" => "labels",
                "comments" => "task_comments",
                "focus-sessions" => "focus_sessions",
                _ => return Err(rusqlite::Error::InvalidQuery),
            };
            let sql = format!(
                "SELECT revision FROM {table} WHERE space_id = ?1 AND layer = ?2 AND id = ?3"
            );
            let rev: Option<i64> = db
                .query_row(&sql, params![space, layer, id], |row| row.get(0))
                .optional()?;
            json!(rev)
        }
        ScopeQuery::Me => {
            let Some(preferences) = read_preferences_json(db, space, layer)? else {
                return Ok(None);
            };
            let inbox: Option<String> = db
                .query_row(
                    "SELECT id FROM projects WHERE space_id = ?1 AND layer = ?2 AND is_inbox = 1",
                    params![space, layer],
                    |row| row.get(0),
                )
                .optional()?;
            let Some(inbox) = inbox else {
                return Ok(None);
            };
            json!({ "preferences": preferences, "inboxProjectId": inbox })
        }
        ScopeQuery::Preferences => {
            let Some(preferences) = read_preferences_json(db, space, layer)? else {
                return Ok(None);
            };
            preferences
        }
        ScopeQuery::TaskComments { task_id } => {
            let raw: String =
                db.query_row(TASK_COMMENTS, params![space, layer, task_id], |row| {
                    row.get(0)
                })?;
            serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?
        }
        ScopeQuery::CommentContext {
            task_id,
            comment_id,
        } => {
            let raw: Option<String> = db
                .query_row(
                    COMMENT_CONTEXT,
                    params![space, layer, task_id, comment_id],
                    |row| row.get(0),
                )
                .optional()?;
            match raw {
                Some(text) => {
                    serde_json::from_str(&text).map_err(|_| rusqlite::Error::InvalidQuery)?
                }
                None => Value::Null,
            }
        }
        ScopeQuery::FocusSessions => {
            let raw: String =
                db.query_row(FOCUS_SESSIONS, params![space, layer], |row| row.get(0))?;
            serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?
        }
    };
    Ok(Some(value))
}

fn merge_touched(left: Option<&Value>, right: &Value) -> Value {
    let Some(left_obj) = left.and_then(Value::as_object) else {
        return right.clone();
    };
    let Some(right_obj) = right.as_object() else {
        return left.cloned().unwrap_or_else(|| json!({}));
    };
    let mut merged = Map::new();
    if left_obj.get("preferences") == Some(&Value::Bool(true))
        || right_obj.get("preferences") == Some(&Value::Bool(true))
    {
        merged.insert("preferences".into(), Value::Bool(true));
    }
    for key in [
        "projects",
        "sections",
        "tasks",
        "labels",
        "taskLabels",
        "occurrences",
        "comments",
        "focusSessions",
    ] {
        let mut set = BTreeSet::new();
        for obj in [left_obj, right_obj] {
            if let Some(items) = obj.get(key).and_then(Value::as_array) {
                for item in items.iter().filter_map(Value::as_str) {
                    set.insert(item.to_owned());
                }
            }
        }
        if !set.is_empty() {
            merged.insert(key.into(), json!(set.into_iter().collect::<Vec<_>>()));
        }
    }
    Value::Object(merged)
}

fn forget_removed_tasks(
    tx: &Transaction,
    space_id: &str,
    removed_ids: Option<&Value>,
) -> rusqlite::Result<Vec<(String, String)>> {
    let Some(ids) = removed_ids.and_then(Value::as_array) else {
        return Ok(Vec::new());
    };
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let json_ids = Value::Array(ids.clone()).to_string();
    let mut removed = attachments::forget_tasks(tx, space_id, &json_ids)?;
    removed.extend(copies::forget_tasks(tx, space_id, &json_ids)?);
    Ok(removed)
}

pub fn commit_changes(
    db: &mut Connection,
    commit: ChangesCommit,
) -> rusqlite::Result<(CommitOutcome, Vec<(String, String)>)> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let selection = &commit.selection;
    let Some(current) = generation(&tx, selection)? else {
        return Ok((CommitOutcome::Conflict("conflict"), Vec::new()));
    };
    let space = &selection.space_id;

    if let Some(QueueUpdate::Append { operation }) = &commit.queue {
        let body = operation.body.as_ref().map(Value::to_string);
        let generated_ids = operation
            .generated_ids
            .as_ref()
            .map(|ids| json!(ids).to_string());
        let duplicate = tx
            .query_row(PENDING_OPERATION, params![space, operation.id], |row| {
                let existing_body: Option<String> = row.get("body")?;
                let existing_ids: Option<String> = row.get("generated_ids")?;
                let existing_body = existing_body.as_deref().map(serde_json::from_str::<Value>);
                Ok(row.get::<_, String>("path")? == operation.path
                    && row.get::<_, String>("method")? == operation.method
                    && row.get::<_, String>("authored_at")? == operation.authored_at
                    && existing_body.as_ref().and_then(|b| b.as_ref().ok())
                        == operation.body.as_ref()
                    && existing_ids == generated_ids
                    && (body.is_none() || existing_body.is_some()))
            })
            .optional()?;
        if let Some(same) = duplicate {
            return if same {
                Ok((CommitOutcome::Duplicate("duplicate"), Vec::new()))
            } else {
                Err(rusqlite::Error::InvalidQuery)
            };
        }
    }

    if current != selection.generation {
        return Ok((CommitOutcome::Conflict("conflict"), Vec::new()));
    }
    let remote: bool = tx.query_row(
        "SELECT kind = 'remote' FROM spaces WHERE id = ?1",
        [space],
        |row| row.get(0),
    )?;
    if remote != commit.queue.is_some() {
        return Err(rusqlite::Error::InvalidQuery);
    }

    let changes_json = commit.changes.to_string();
    for statement in split_statements(APPLY_CHANGES) {
        tx.execute(statement, params![space, "working", changes_json])?;
    }

    match &commit.queue {
        Some(QueueUpdate::Amend { operation }) => {
            let body = operation.body.as_ref().map(Value::to_string);
            let previous_touched: Option<String> = tx
                .query_row(
                    "SELECT touched FROM pending_operations WHERE space_id = ?1 AND id = ?2 AND sent = 0",
                    params![space, operation.id],
                    |row| row.get(0),
                )
                .optional()?
                .flatten();
            let written = tx.execute(
                AMEND_OPERATION,
                params![space, operation.id, operation.authored_at, body],
            )?;
            if written != 1 {
                return Err(rusqlite::Error::InvalidQuery);
            }
            if let Some(touched) = &commit.touched {
                let prev = previous_touched
                    .as_deref()
                    .and_then(|text| serde_json::from_str::<Value>(text).ok());
                let merged = merge_touched(prev.as_ref(), touched);
                tx.execute(
                    SET_OPERATION_TOUCHED,
                    params![space, operation.id, merged.to_string()],
                )?;
            }
        }
        Some(QueueUpdate::Cancel { operation_id }) => {
            let written = tx.execute(
                "DELETE FROM pending_operations WHERE space_id = ?1 AND id = ?2 AND sent = 0",
                params![space, operation_id],
            )?;
            if written != 1 {
                return Err(rusqlite::Error::InvalidQuery);
            }
        }
        Some(QueueUpdate::Append { operation }) => {
            let body = operation.body.as_ref().map(Value::to_string);
            let generated_ids = operation
                .generated_ids
                .as_ref()
                .map(|ids| json!(ids).to_string());
            let written = tx.execute(
                APPEND_OPERATION,
                params![
                    space,
                    operation.id,
                    operation.method,
                    operation.path,
                    operation.authored_at,
                    body,
                    generated_ids
                ],
            )?;
            if written != 1 {
                return Err(rusqlite::Error::InvalidQuery);
            }
            if let Some(touched) = &commit.touched {
                tx.execute(
                    SET_OPERATION_TOUCHED,
                    params![space, operation.id, touched.to_string()],
                )?;
            }
            tx.execute(ADVANCE_SEQUENCE, [space])?;
        }
        None => {}
    }

    let removed_files =
        forget_removed_tasks(&tx, space, commit.changes.pointer("/product/tasks/remove"))?;
    let next_generation = tx.query_row(
        ADVANCE_GENERATION,
        params![space, selection.epoch, selection.generation],
        |row| row.get(0),
    )?;
    tx.commit()?;
    Ok((
        CommitOutcome::Applied {
            generation: next_generation,
        },
        removed_files,
    ))
}

pub fn reconcile_replica(
    db: &mut Connection,
    request: ReconcileRequest,
) -> rusqlite::Result<(CommitOutcome, Vec<(String, String)>)> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let selection = &request.selection;
    if generation(&tx, selection)? != Some(selection.generation) {
        return Ok((CommitOutcome::Conflict("conflict"), Vec::new()));
    }
    let space = &selection.space_id;

    let is_replace = request
        .snapshot
        .as_ref()
        .and_then(|s| s.get("replace"))
        .and_then(Value::as_bool)
        .unwrap_or(false);

    if let Some(snapshot) = &request.snapshot {
        let payload = snapshot.to_string();
        for statement in split_statements(APPLY_SNAPSHOT) {
            tx.execute(statement, params![space, "confirmed", payload])?;
        }
    }

    // Collect `touched` from all pending operations (remaining + removed) and merge with caller's delta touched.
    let mut stmt = tx.prepare("SELECT touched FROM pending_operations WHERE space_id = ?1")?;
    let touched_rows: Vec<Option<String>> = stmt
        .query_map([space], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    drop(stmt);

    let copy_all = is_replace || touched_rows.iter().any(Option::is_none);
    let touched_json = if copy_all {
        json!({ "all": true }).to_string()
    } else {
        let mut merged = request.touched.unwrap_or_else(|| json!({}));
        for raw in touched_rows.into_iter().flatten() {
            if let Ok(value) = serde_json::from_str::<Value>(&raw) {
                merged = merge_touched(Some(&merged), &value);
            }
        }
        merged.to_string()
    };
    for statement in split_statements(COPY_TOUCHED) {
        tx.execute(statement, params![space, touched_json])?;
    }

    if !request.removed.is_empty() {
        tx.execute(
            "DELETE FROM pending_operations WHERE space_id = ?1 AND id IN (SELECT value FROM json_each(?2))",
            params![space, json!(request.removed).to_string()],
        )?;
    }

    tx.execute(
        "UPDATE replica_state SET cursor = ?2, notice = COALESCE(?3, notice) WHERE space_id = ?1",
        params![space, request.cursor, request.notice],
    )?;
    if let Some(email) = &request.email {
        tx.execute(
            "UPDATE spaces SET account_email = ?2 WHERE id = ?1",
            params![space, email],
        )?;
    }

    let removed_files = if is_replace {
        let mut removed = attachments::forget_missing_tasks(&tx)?;
        removed.extend(copies::forget_missing_tasks(&tx)?);
        removed
    } else {
        forget_removed_tasks(
            &tx,
            space,
            request
                .snapshot
                .as_ref()
                .and_then(|s| s.pointer("/tasks/remove")),
        )?
    };

    let next_generation = tx.query_row(
        ADVANCE_GENERATION,
        params![space, selection.epoch, selection.generation],
        |row| row.get(0),
    )?;
    tx.commit()?;
    Ok((
        CommitOutcome::Applied {
            generation: next_generation,
        },
        removed_files,
    ))
}

pub fn apply_replay(
    db: &mut Connection,
    commit: ReplayCommit,
) -> rusqlite::Result<(CommitOutcome, Vec<(String, String)>)> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let selection = &commit.selection;
    if generation(&tx, selection)? != Some(selection.generation) {
        return Ok((CommitOutcome::Conflict("conflict"), Vec::new()));
    }
    let space = &selection.space_id;
    let mut removed_files = Vec::new();
    if let Some(changes) = &commit.changes {
        let changes_json = changes.to_string();
        for statement in split_statements(APPLY_CHANGES) {
            tx.execute(statement, params![space, "working", changes_json])?;
        }
        removed_files = forget_removed_tasks(&tx, space, changes.pointer("/product/tasks/remove"))?;
    }
    tx.execute(
        SET_OPERATION_TOUCHED,
        params![space, commit.operation_id, commit.touched.to_string()],
    )?;
    let next_generation = tx.query_row(
        ADVANCE_GENERATION,
        params![space, selection.epoch, selection.generation],
        |row| row.get(0),
    )?;
    tx.commit()?;
    Ok((
        CommitOutcome::Applied {
            generation: next_generation,
        },
        removed_files,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::WorkspaceStore;
    use std::fs;

    fn seed_local(store: &WorkspaceStore) -> i64 {
        let doc = json!({
            "version": 1,
            "active": "local",
            "local": {
                "preferences": { "timezone": "UTC", "theme": "system" },
                "projects": [{
                    "id": "inbox", "revision": 1, "isInbox": true,
                    "data": { "name": "Caixa de entrada", "description": "", "color": null, "icon": "hash", "archived": false, "view": { "layout": "list", "sortMode": "manual", "showCompleted": false }, "createdAt": "2026-03-10T12:00:00Z" }
                }],
                "sections": [],
                "tasks": [{
                    "id": "t1", "revision": 1, "projectId": "inbox", "sectionId": null, "parentId": null, "occurrenceId": null,
                    "data": { "title": "Original", "description": "", "priority": 4, "position": 0, "createdAt": "2026-03-10T12:00:00Z", "completedAt": null, "dueDate": null, "dueTime": null, "recurrenceRule": null }
                }],
                "labels": [], "taskLabels": [], "occurrences": [], "comments": [], "focusSessions": []
            }
        });
        store
            .write_relational(None, doc, |c| store.storage_key(c))
            .unwrap()
            .generation
    }

    #[test]
    fn commits_scoped_changes_removes_task_attachments_and_reopens() {
        let dir = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new_dev(dir.path().to_path_buf());
        let gen = seed_local(&store);

        // Save a local attachment on task `t1`.
        let mut db = store.open_relational(|c| store.storage_key(c)).unwrap();
        let att_path = store.attachment_path("inbox", "att-1");
        fs::create_dir_all(att_path.parent().unwrap()).unwrap();
        fs::write(&att_path, b"payload").unwrap();
        db.execute(
            "INSERT INTO native_attachments (space_id, id, task_id, name, content_type, size, duration_ms, created_at, thumbnail)
             VALUES ('inbox', 'att-1', 't1', 'doc.txt', 'text/plain', 7, NULL, '2026-03-10T12:00:00Z', NULL)",
            [],
        )
        .unwrap();

        // Read scope for `t1`.
        let scoped = read_scope(
            &db,
            ScopeRequest {
                selection: Selection {
                    space_id: "inbox".into(),
                    epoch: String::new(),
                    generation: gen,
                },
                layer: None,
                query: ScopeQuery::Scope {
                    scope: json!({ "tasks": [{ "family": "t1" }] }),
                },
            },
        )
        .unwrap()
        .unwrap();
        assert_eq!(scoped["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(scoped["tasks"][0]["id"], "t1");

        // Delete `t1` via `commit_changes`: attachment row and file must be cleaned up.
        let (outcome, removed) = commit_changes(
            &mut db,
            ChangesCommit {
                selection: Selection {
                    space_id: "inbox".into(),
                    epoch: String::new(),
                    generation: gen,
                },
                changes: json!({
                    "product": {
                        "projects": { "upsert": [], "remove": [] },
                        "sections": { "upsert": [], "remove": [] },
                        "tasks": { "upsert": [], "remove": ["t1"] },
                        "labels": { "upsert": [], "remove": [] },
                        "taskLabels": { "upsert": [], "remove": [] },
                        "occurrences": {}
                    }
                }),
                queue: None,
                touched: None,
            },
        )
        .unwrap();
        assert_eq!(
            outcome,
            CommitOutcome::Applied {
                generation: gen + 1
            }
        );
        assert_eq!(removed, vec![("inbox".to_owned(), "att-1".to_owned())]);
        store.remove_attachment_files(&removed);
        assert!(!att_path.exists());
        drop(db);

        // Reopen from scratch and verify the deletion persisted.
        let reopened = WorkspaceStore::new_dev(dir.path().to_path_buf());
        let db2 = reopened
            .open_relational(|c| reopened.storage_key(c))
            .unwrap();
        let remaining: i64 = db2
            .query_row(
                "SELECT count(*) FROM tasks WHERE space_id = 'inbox'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(remaining, 0);
        let remaining_att: i64 = db2
            .query_row("SELECT count(*) FROM native_attachments", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_att, 0);
    }

    #[test]
    fn rolls_back_commit_changes_on_sqlite_full() {
        let dir = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new_dev(dir.path().to_path_buf());
        let gen = seed_local(&store);

        let mut db = store.open_relational(|c| store.storage_key(c)).unwrap();
        let pages: i64 = db
            .pragma_query_value(None, "page_count", |r| r.get(0))
            .unwrap();
        db.pragma_update(None, "max_page_count", pages).unwrap();

        let huge = "x".repeat(256 * 1024);
        let err = commit_changes(
            &mut db,
            ChangesCommit {
                selection: Selection {
                    space_id: "inbox".into(),
                    epoch: String::new(),
                    generation: gen,
                },
                changes: json!({
                    "product": {
                        "projects": { "upsert": [], "remove": [] },
                        "sections": { "upsert": [], "remove": [] },
                        "tasks": {
                            "upsert": [{
                                "id": "t1", "revision": 2, "projectId": "inbox", "sectionId": null, "parentId": null, "occurrenceId": null,
                                "data": { "title": "Updated", "description": huge, "priority": 4, "position": 0, "createdAt": "2026-03-10T12:00:00Z", "completedAt": null, "dueDate": null, "dueTime": null, "recurrenceRule": null }
                            }],
                            "remove": []
                        },
                        "labels": { "upsert": [], "remove": [] },
                        "taskLabels": { "upsert": [], "remove": [] },
                        "occurrences": {}
                    }
                }),
                queue: None,
                touched: None,
            },
        )
        .unwrap_err();
        assert_eq!(err.sqlite_error_code(), Some(rusqlite::ErrorCode::DiskFull));

        // Both the task title and selection generation must remain untouched after rollback.
        let title: String = db
            .query_row("SELECT title FROM tasks WHERE id = 't1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(title, "Original");
        let current_gen: i64 = db
            .query_row("SELECT generation FROM selection WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(current_gen, gen);
    }

    #[test]
    fn reconciles_remote_replica_and_preserves_local_space_on_switch() {
        let dir = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new_dev(dir.path().to_path_buf());
        let remote_id = "remote:https://feito.test:u1";
        let workspace = json!({
            "preferences": { "timezone": "UTC", "theme": "system" },
            "projects": [{
                "id": "inbox", "revision": 1, "isInbox": true,
                "data": { "name": "Caixa de entrada", "description": "", "color": null, "icon": "hash", "archived": false, "view": { "layout": "list", "sortMode": "manual", "showCompleted": false }, "createdAt": "2026-03-10T12:00:00Z" }
            }],
            "sections": [],
            "tasks": [{
                "id": "t1", "revision": 1, "projectId": "inbox", "sectionId": null, "parentId": null, "occurrenceId": null,
                "data": { "title": "Antes", "description": "", "priority": 4, "position": 0, "createdAt": "2026-03-10T12:00:00Z", "completedAt": null, "dueDate": null, "dueTime": null, "recurrenceRule": null }
            }],
            "labels": [], "taskLabels": [], "occurrences": [], "comments": [], "focusSessions": []
        });
        let doc = json!({
            "version": 1,
            "active": "server",
            "local": workspace,
            "server": {
                "origin": "https://feito.test",
                "user": { "id": "u1", "email": "ana@feito.test" },
                "cursor": 1,
                "confirmed": workspace,
                "working": workspace,
                "pending": []
            }
        });
        let gen = store
            .write_relational(None, doc, |c| store.storage_key(c))
            .unwrap()
            .generation;

        let mut db = store.open_relational(|c| store.storage_key(c)).unwrap();
        // Queue a local edit on `t1` in the remote space.
        let (outcome, _) = commit_changes(
            &mut db,
            ChangesCommit {
                selection: Selection {
                    space_id: remote_id.into(),
                    epoch: String::new(),
                    generation: gen,
                },
                changes: json!({
                    "product": {
                        "projects": { "upsert": [], "remove": [] },
                        "sections": { "upsert": [], "remove": [] },
                        "tasks": {
                            "upsert": [{
                                "id": "t1", "revision": 2, "projectId": "inbox", "sectionId": null, "parentId": null, "occurrenceId": null,
                                "data": { "title": "Editada local", "description": "", "priority": 4, "position": 0, "createdAt": "2026-03-10T12:00:00Z", "completedAt": null, "dueDate": null, "dueTime": null, "recurrenceRule": null }
                            }],
                            "remove": []
                        },
                        "labels": { "upsert": [], "remove": [] },
                        "taskLabels": { "upsert": [], "remove": [] },
                        "occurrences": {}
                    }
                }),
                queue: Some(QueueUpdate::Append {
                    operation: Operation {
                        id: "op-1".into(),
                        method: "PATCH".into(),
                        path: "/tasks/t1".into(),
                        authored_at: "2026-03-10T12:01:00Z".into(),
                        body: Some(json!({ "revision": 1, "title": "Editada local" })),
                        generated_ids: None,
                    },
                }),
                touched: Some(json!({ "tasks": ["t1"] })),
            },
        )
        .unwrap();
        let gen2 = match outcome {
            CommitOutcome::Applied { generation } => generation,
            other => panic!("unexpected outcome: {other:?}"),
        };

        // Reconcile server confirmation of `op-1` with incremental delta.
        let (rec, _) = reconcile_replica(
            &mut db,
            ReconcileRequest {
                selection: Selection {
                    space_id: remote_id.into(),
                    epoch: String::new(),
                    generation: gen2,
                },
                snapshot: Some(json!({
                    "tasks": {
                        "upsert": [{
                            "id": "t1", "revision": 2, "projectId": "inbox", "sectionId": null, "parentId": null, "occurrenceId": null,
                            "data": { "title": "Editada local", "description": "", "priority": 4, "position": 0, "createdAt": "2026-03-10T12:00:00Z", "completedAt": null, "dueDate": null, "dueTime": null, "recurrenceRule": null }
                        }],
                        "remove": []
                    }
                })),
                touched: Some(json!({ "tasks": ["t1"] })),
                removed: vec!["op-1".into()],
                cursor: 2,
                notice: None,
                email: None,
            },
        )
        .unwrap();
        assert_eq!(
            rec,
            CommitOutcome::Applied {
                generation: gen2 + 1
            }
        );

        let confirmed_title: String = db
            .query_row(
                "SELECT title FROM tasks WHERE space_id = ?1 AND layer = 'confirmed' AND id = 't1'",
                [remote_id],
                |r| r.get(0),
            )
            .unwrap();
        let local_title: String = db
            .query_row(
                "SELECT title FROM tasks WHERE space_id = 'inbox' AND layer = 'working' AND id = 't1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(confirmed_title, "Editada local");
        assert_eq!(local_title, "Antes");
    }
}
