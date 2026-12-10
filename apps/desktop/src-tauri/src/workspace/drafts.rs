//! Drafts of task titles and descriptions, kept only on this computer until the task is saved or the
//! edit is cancelled. They never join the queue or reach a server. The queries check the open selection,
//! so a draft scheduled before a switch never lands in another space.

use std::time::{Duration as StdDuration, SystemTime};

use rusqlite::params;
use serde::Deserialize;
use serde_json::json;

use super::attachments::blocking;
use super::*;

const READ: &str = include_str!("../../../../../packages/core/sqlite/queries/task-draft-read.sql");
const WRITE: &str =
    include_str!("../../../../../packages/core/sqlite/queries/task-draft-write.sql");
const REMOVE: &str =
    include_str!("../../../../../packages/core/sqlite/queries/task-draft-remove.sql");
const PRUNE: &str =
    include_str!("../../../../../packages/core/sqlite/queries/task-draft-prune.sql");
/// Forgotten drafts (a deleted task, a day that passed) leave on the next write.
const RETENTION: StdDuration = StdDuration::from_secs(30 * 24 * 60 * 60);

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum DraftRequest {
    Read {
        space_id: String,
        epoch: String,
        context: String,
    },
    Write {
        space_id: String,
        epoch: String,
        context: String,
        title: Option<String>,
        description: Option<String>,
        saved_at: String,
    },
    Remove {
        space_id: String,
        epoch: String,
        context: String,
    },
    /// Signing out of a server forgets the drafts of its account.
    Clear { space_id: String },
}

fn iso(time: SystemTime) -> String {
    let duration = time
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    let seconds = duration.as_secs() as i64;
    let (days, rest) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600,
        rest % 3_600 / 60,
        rest % 60,
        duration.subsec_millis()
    )
}

impl WorkspaceStore {
    pub(super) fn run_draft(
        &self,
        request: DraftRequest,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Value> {
        let failed = |_| STORE_ERROR;
        let db = self.open_relational(load_key)?;
        match request {
            DraftRequest::Read {
                space_id,
                epoch,
                context,
            } => db
                .query_row(READ, params![space_id, epoch, context], |row| {
                    let title: Option<String> = row.get(0)?;
                    let description: Option<String> = row.get(1)?;
                    let saved_at: String = row.get(2)?;
                    let mut draft = json!({ "savedAt": saved_at });
                    if let Some(title) = title {
                        draft["title"] = title.into();
                    }
                    if let Some(description) = description {
                        draft["description"] = description.into();
                    }
                    Ok(draft)
                })
                .optional()
                .map(|draft| draft.unwrap_or(Value::Null))
                .map_err(failed),
            DraftRequest::Write {
                space_id,
                epoch,
                context,
                title,
                description,
                saved_at,
            } => {
                let cutoff = iso(SystemTime::now() - RETENTION);
                db.execute_batch("BEGIN IMMEDIATE").map_err(failed)?;
                let result = db
                    .execute(PRUNE, [cutoff])
                    .and_then(|_| {
                        db.execute(
                            WRITE,
                            params![space_id, epoch, context, title, description, saved_at],
                        )
                    })
                    .and_then(|_| db.execute_batch("COMMIT"));
                if result.is_err() {
                    let _ = db.execute_batch("ROLLBACK");
                }
                result.map(|_| Value::Null).map_err(failed)
            }
            DraftRequest::Remove {
                space_id,
                epoch,
                context,
            } => db
                .execute(REMOVE, params![space_id, epoch, context])
                .map(|_| Value::Null)
                .map_err(failed),
            DraftRequest::Clear { space_id } => db
                .execute("DELETE FROM task_drafts WHERE space_id = ?1", [space_id])
                .map(|_| Value::Null)
                .map_err(failed),
        }
    }
}

#[tauri::command]
pub async fn task_drafts(
    store: State<'_, WorkspaceStore>,
    request: DraftRequest,
) -> Result<Value, String> {
    blocking(&store, move |store| {
        store.run_draft(request, |can_create| store.storage_key(can_create))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::super::attachments::tests::{document, key};
    use super::*;

    const HOME: &str = "remote:https://casa.example:ana";

    fn store() -> (tempfile::TempDir, WorkspaceStore) {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(directory.path().into(), "app.feito.drafts.test".into());
        let workspace = document(&["task"])["local"].take();
        let snapshot = scoped::snapshot_for_workspace(workspace);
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
                    snapshot: Some(snapshot),
                    remove_origin: None,
                },
                key,
            )
            .unwrap();
        (directory, store)
    }

    fn epoch(store: &WorkspaceStore) -> String {
        let db = store.open_relational(key).unwrap();
        db.query_row("SELECT epoch FROM selection WHERE id = 1", [], |row| {
            row.get(0)
        })
        .unwrap()
    }

    fn run(store: &WorkspaceStore, request: Value) -> Value {
        store
            .run_draft(serde_json::from_value(request).unwrap(), key)
            .unwrap()
    }

    #[test]
    fn keeps_a_draft_for_the_open_selection_until_removed() {
        let (_directory, store) = store();
        let epoch = epoch(&store);
        run(
            &store,
            json!({ "kind": "write", "spaceId": HOME, "epoch": epoch, "context": "edit:task", "title": "Comprar pão",
                    "description": null, "savedAt": "2026-12-10T12:00:00.000Z" }),
        );
        let read =
            json!({ "kind": "read", "spaceId": HOME, "epoch": epoch, "context": "edit:task" });
        assert_eq!(
            run(&store, read.clone()),
            json!({ "title": "Comprar pão", "savedAt": "2026-12-10T12:00:00.000Z" })
        );
        // Another selection neither reads nor writes this space.
        let stale =
            json!({ "kind": "read", "spaceId": HOME, "epoch": "other", "context": "edit:task" });
        assert_eq!(run(&store, stale), Value::Null);
        run(
            &store,
            json!({ "kind": "write", "spaceId": HOME, "epoch": "other", "context": "edit:other", "title": "x",
                    "description": null, "savedAt": "2026-12-10T12:00:00.000Z" }),
        );
        assert_eq!(
            run(
                &store,
                json!({ "kind": "read", "spaceId": HOME, "epoch": epoch, "context": "edit:other" })
            ),
            Value::Null
        );
        run(
            &store,
            json!({ "kind": "remove", "spaceId": HOME, "epoch": epoch, "context": "edit:task" }),
        );
        assert_eq!(run(&store, read), Value::Null);
    }

    #[test]
    fn clears_the_drafts_of_a_space_and_prunes_forgotten_ones() {
        let (_directory, store) = store();
        let epoch = epoch(&store);
        run(
            &store,
            json!({ "kind": "write", "spaceId": HOME, "epoch": epoch, "context": "old", "title": "Antigo",
                    "description": null, "savedAt": "2020-01-01T00:00:00.000Z" }),
        );
        run(
            &store,
            json!({ "kind": "write", "spaceId": HOME, "epoch": epoch, "context": "new", "title": null,
                    "description": "Notas", "savedAt": iso(SystemTime::now()) }),
        );
        let read = |context: &str| json!({ "kind": "read", "spaceId": HOME, "epoch": epoch, "context": context });
        assert_eq!(run(&store, read("old")), Value::Null);
        assert_eq!(run(&store, read("new"))["description"], "Notas");
        run(&store, json!({ "kind": "clear", "spaceId": HOME }));
        assert_eq!(run(&store, read("new")), Value::Null);
    }

    #[test]
    fn formats_instants_like_the_webview() {
        let instant = SystemTime::UNIX_EPOCH + StdDuration::from_millis(1_765_368_000_123);
        assert_eq!(iso(instant), "2025-12-10T12:00:00.123Z");
    }
}
