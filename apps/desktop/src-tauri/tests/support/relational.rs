use rusqlite::{params, Connection, OptionalExtension, Row, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;

macro_rules! query {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../../packages/core/sqlite/queries/",
            $name,
            ".sql"
        ))
    };
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    pub space_id: String,
    pub epoch: String,
    pub generation: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangesEdit {
    pub selection: Selection,
    pub changes: Value,
    pub operation: Value,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(untagged)]
pub enum Commit {
    Applied { generation: i64 },
    Conflict(&'static str),
    Duplicate(&'static str),
}

fn generation(db: &Connection, selection: &Selection) -> rusqlite::Result<Option<i64>> {
    db.query_row(
        query!("check-selection"),
        params![selection.space_id, selection.epoch],
        |row| row.get(0),
    )
    .optional()
}

pub fn commit_changes(db: &mut Connection, edit: ChangesEdit) -> rusqlite::Result<Commit> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let selection = &edit.selection;
    let Some(current) = generation(&tx, selection)? else {
        return Ok(Commit::Conflict("conflict"));
    };
    let space = &selection.space_id;
    let op = &edit.operation;
    let op_id = op["id"].as_str().ok_or(rusqlite::Error::InvalidQuery)?;
    let existing: Option<String> = tx
        .query_row(
            "SELECT id FROM pending_operations WHERE space_id = ?1 AND id = ?2",
            params![space, op_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_some() {
        return Ok(Commit::Duplicate("duplicate"));
    }
    if current != selection.generation {
        return Ok(Commit::Conflict("conflict"));
    }
    let changes_json = edit.changes.to_string();
    for stmt in query!("apply-changes")
        .split(";\n")
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        tx.execute(stmt, params![space, "working", changes_json])?;
    }
    let body = op.get("body").map(Value::to_string);
    let generated_ids = op.get("generatedIds").map(Value::to_string);
    tx.execute(
        query!("append-operation"),
        params![
            space,
            op_id,
            op["method"].as_str().unwrap_or(""),
            op["path"].as_str().unwrap_or(""),
            op["authoredAt"].as_str().unwrap_or(""),
            body,
            generated_ids
        ],
    )?;
    tx.execute(query!("advance-sequence"), [space])?;
    let next_generation = tx.query_row(
        query!("advance-generation"),
        params![space, selection.epoch, selection.generation],
        |row| row.get(0),
    )?;
    tx.commit()?;
    Ok(Commit::Applied {
        generation: next_generation,
    })
}

const MIGRATIONS: &[&str] = &[
    include_str!("../../../../../packages/core/sqlite/migrations/001-initial.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/002-import-layer.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/003-save-profile.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/004-read-profile.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/005-manual-order.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/006-agenda-layouts.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/007-parent-projects.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/008-task-comments.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/009-appearance.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/010-accent-colors.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/011-more-accent-colors.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/012-custom-accent.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/013-sync-pause.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/014-sent-operations.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/015-theme-names.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/016-focus-sessions.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/017-touched.sql"),
];

#[derive(Debug, Serialize, PartialEq)]
pub struct Task {
    id: String,
    title: String,
    revision: i64,
}

fn task_row(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get("id")?,
        title: row.get("title")?,
        revision: row.get("revision")?,
    })
}

pub fn migrate(db: &mut Connection) -> rusqlite::Result<()> {
    if rusqlite::version_number() < 3_038_000 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY;")?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i64 = tx.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let version = usize::try_from(version).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let pending = MIGRATIONS
        .get(version..)
        .ok_or(rusqlite::Error::InvalidQuery)?;
    if version == 0 {
        let empty: bool = tx.query_row("SELECT count(*) = 0 FROM sqlite_schema", [], |row| {
            row.get(0)
        })?;
        if !empty {
            return Err(rusqlite::Error::InvalidQuery);
        }
    }
    for script in pending {
        tx.execute_batch(script)?;
    }
    if !pending.is_empty() {
        tx.pragma_update(None, "user_version", MIGRATIONS.len())?;
    }
    tx.commit()
}

pub fn read_project(
    db: &mut Connection,
    selection: Selection,
    id: &str,
) -> rusqlite::Result<Option<Vec<Task>>> {
    let tx = db.transaction()?;
    if generation(&tx, &selection)? != Some(selection.generation) {
        return Ok(None);
    }
    let rows = tx
        .prepare(query!("project-tasks"))?
        .query_map(params![selection.space_id, "working", id], task_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    tx.commit()?;
    Ok(Some(rows))
}

pub fn read_task_context(
    db: &mut Connection,
    selection: Selection,
    id: &str,
) -> rusqlite::Result<Option<String>> {
    let tx = db.transaction()?;
    if generation(&tx, &selection)? != Some(selection.generation) {
        return Ok(None);
    }
    let json = tx
        .query_row(
            query!("task-context"),
            params![selection.space_id, "working", id],
            |row| row.get(0),
        )
        .optional()?;
    tx.commit()?;
    Ok(json)
}
