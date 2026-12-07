//! Task attachments kept on this computer. The database holds the link to the task and the
//! metadata. Each file is sealed in a folder of its space, with a key derived for that space.
use std::{
    collections::HashSet,
    time::{Duration, SystemTime},
};

use chacha20poly1305::{aead::AeadInPlace, Tag};
use hkdf::Hkdf;
use percent_encoding::percent_decode_str;
use rusqlite::{params, Row, Transaction, TransactionBehavior};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::ipc::{InvokeResponseBody, Request, Response};

use super::*;
use crate::server::{is_uuid, raw_body, MAX_ATTACHMENT_BYTES};

pub(super) const DIRECTORY: &str = "attachments";
const TABLE: &str = "CREATE TABLE IF NOT EXISTS native_attachments (
    space_id TEXT NOT NULL,
    id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL CHECK (size >= 0),
    duration_ms INTEGER CHECK (duration_ms >= 0),
    created_at TEXT NOT NULL,
    thumbnail TEXT,
    PRIMARY KEY (space_id, id)
) STRICT, WITHOUT ROWID;";
/// The list carries every thumbnail, so they must stay small.
const MAX_THUMBNAIL_BYTES: usize = 32 * 1024;
const FILE_HEADER: &[u8; 8] = b"FEITOAT1";
const TAG_BYTES: usize = 16;
/// Long enough for any write still in progress in another process.
const UNFINISHED_AGE: Duration = Duration::from_secs(24 * 60 * 60);
pub(super) const INVALID: &str = "O anexo solicitado é inválido.";
pub(super) const WRITE_ERROR: &str = "Não foi possível guardar o anexo neste computador.";
pub(super) const READ_ERROR: &str = "Não foi possível abrir o anexo guardado neste computador.";

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalAttachment {
    pub(super) id: String,
    pub(super) task_id: String,
    pub(super) name: String,
    pub(super) content_type: String,
    pub(super) size: u64,
    pub(super) duration_ms: Option<u64>,
    pub(super) created_at: String,
    /// Small JPEG of an image, in base64.
    pub(super) thumbnail: Option<String>,
}

#[derive(Debug, PartialEq)]
pub(super) enum Saved {
    Stored,
    TaskMissing,
    IdInUse,
}

/// Counts of the files saved before `task_attachment_counts` existed. Finds nothing once every
/// file is counted, so it runs at each opening.
const COUNT_MISSING: &str = "INSERT INTO task_attachment_counts (space_id, layer, task_id, total)
SELECT a.space_id, 'working', a.task_id, count(*)
FROM native_attachments AS a
WHERE EXISTS (SELECT 1 FROM tasks AS t WHERE t.space_id = a.space_id AND t.layer = 'working' AND t.id = a.task_id)
    AND NOT EXISTS (
        SELECT 1 FROM task_attachment_counts AS c
        WHERE c.space_id = a.space_id AND c.layer = 'working' AND c.task_id = a.task_id
    )
GROUP BY a.space_id, a.task_id";

pub(super) fn create_table(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch(TABLE)?;
    db.execute(COUNT_MISSING, [])?;
    Ok(())
}

/// Keeps the count of the task in the working layer, which task details and lists read.
fn count_added(tx: &Transaction, space_id: &str, task_id: &str) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO task_attachment_counts (space_id, layer, task_id, total)
         VALUES (?1, 'working', ?2, 1)
         ON CONFLICT (space_id, layer, task_id) DO UPDATE SET total = total + 1",
        [space_id, task_id],
    )?;
    Ok(())
}

fn count_removed(tx: &Transaction, space_id: &str, task_id: &str) -> rusqlite::Result<()> {
    tx.execute(
        "DELETE FROM task_attachment_counts
         WHERE space_id = ?1 AND layer = 'working' AND task_id = ?2 AND total <= 1",
        [space_id, task_id],
    )?;
    tx.execute(
        "UPDATE task_attachment_counts SET total = total - 1
         WHERE space_id = ?1 AND layer = 'working' AND task_id = ?2",
        [space_id, task_id],
    )?;
    Ok(())
}

fn attachment_row(row: &Row) -> rusqlite::Result<LocalAttachment> {
    Ok(LocalAttachment {
        id: row.get(0)?,
        task_id: row.get(1)?,
        name: row.get(2)?,
        content_type: row.get(3)?,
        size: row.get(4)?,
        duration_ms: row.get(5)?,
        created_at: row.get(6)?,
        thumbnail: row.get(7)?,
    })
}

pub(super) fn valid_thumbnail(thumbnail: &str) -> bool {
    thumbnail.len() <= MAX_THUMBNAIL_BYTES
        && thumbnail.starts_with("/9j/")
        && thumbnail
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"+/=".contains(&byte))
}

fn space_folder(space_id: &str) -> String {
    // Space IDs of servers contain an address and an account.
    Sha256::digest(space_id)[..16]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn space_key(root: &StoreKey, space_id: &str) -> StoreResult<StoreKey> {
    let mut key = Zeroizing::new([0; 32]);
    Hkdf::<Sha256>::new(None, &root[..])
        .expand_multi_info(
            &[b"Feito/attachments/v1\0", space_id.as_bytes()],
            &mut key[..],
        )
        .map_err(|_| KEY_ERROR)?;
    Ok(key)
}

/// Seals in place, so a large file is not copied in memory.
fn seal_file(
    key: &StoreKey,
    id: &str,
    contents: &mut [u8],
) -> StoreResult<([u8; NONCE_BYTES], Tag)> {
    let mut nonce = [0; NONCE_BYTES];
    OsRng.try_fill_bytes(&mut nonce).map_err(|_| STORE_ERROR)?;
    let tag = cipher(key)?
        .encrypt_in_place_detached(XNonce::from_slice(&nonce), id.as_bytes(), contents)
        .map_err(|_| WRITE_ERROR)?;
    Ok((nonce, tag))
}

fn open_file(key: &StoreKey, id: &str, mut sealed: Vec<u8>) -> StoreResult<Vec<u8>> {
    const START: usize = FILE_HEADER.len() + NONCE_BYTES + TAG_BYTES;
    if sealed.len() < START || !sealed.starts_with(FILE_HEADER) {
        return Err(READ_ERROR);
    }
    let mut contents = sealed.split_off(START);
    let (nonce, tag) = sealed[FILE_HEADER.len()..].split_at(NONCE_BYTES);
    cipher(key)?
        .decrypt_in_place_detached(
            XNonce::from_slice(nonce),
            id.as_bytes(),
            &mut contents,
            Tag::from_slice(tag),
        )
        .map_err(|_| READ_ERROR)?;
    Ok(contents)
}

/// Drops the attachments whose task, or whole space, left the workspace in this transaction.
pub(super) fn forget_tasks(
    tx: &Transaction,
    space_id: &str,
    task_ids_json: &str,
) -> rusqlite::Result<Vec<(String, String)>> {
    tx.prepare(
        "DELETE FROM native_attachments
         WHERE space_id = ?1 AND task_id IN (SELECT value FROM json_each(?2))
         RETURNING space_id, id",
    )?
    .query_map(params![space_id, task_ids_json], |row| {
        Ok((row.get(0)?, row.get(1)?))
    })?
    .collect()
}

pub(super) fn forget_missing_tasks(tx: &Transaction) -> rusqlite::Result<Vec<(String, String)>> {
    tx.prepare(
        "DELETE FROM native_attachments
         WHERE NOT EXISTS (
             SELECT 1 FROM tasks
             WHERE tasks.space_id = native_attachments.space_id
               AND tasks.layer = 'working' AND tasks.id = native_attachments.task_id
         )
         RETURNING space_id, id",
    )?
    .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
    .collect()
}

impl WorkspaceStore {
    pub(super) fn attachment_path(&self, space_id: &str, id: &str) -> PathBuf {
        self.directory
            .join(DIRECTORY)
            .join(space_folder(space_id))
            .join(id)
    }

    /// The caller names the file inside the transaction that records it.
    pub(super) fn write_sealed(
        &self,
        path: &Path,
        space_id: &str,
        id: &str,
        mut contents: Vec<u8>,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<tempfile::NamedTempFile> {
        let folder = path.parent().ok_or(WRITE_ERROR)?;
        private_directory()
            .recursive(true)
            .create(folder)
            .map_err(|_| WRITE_ERROR)?;
        let key = space_key(&load_key(false)?, space_id)?;
        let (nonce, tag) = seal_file(&key, id, &mut contents)?;
        let mut file = tempfile::NamedTempFile::new_in(folder).map_err(|_| WRITE_ERROR)?;
        for part in [&FILE_HEADER[..], &nonce, &tag, &contents] {
            file.write_all(part).map_err(|_| WRITE_ERROR)?;
        }
        file.as_file().sync_all().map_err(|_| WRITE_ERROR)?;
        Ok(file)
    }

    pub(super) fn read_sealed(
        &self,
        space_id: &str,
        id: &str,
        size: u64,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Vec<u8>> {
        let sealed = fs::read(self.attachment_path(space_id, id)).map_err(|_| READ_ERROR)?;
        let contents = open_file(&space_key(&load_key(false)?, space_id)?, id, sealed)?;
        if contents.len() as u64 != size {
            return Err(READ_ERROR);
        }
        Ok(contents)
    }

    /// Best effort: a file left behind has no record and goes away the next time the app opens.
    pub(super) fn remove_attachment_files(&self, removed: &[(String, String)]) {
        for (space_id, id) in removed {
            let _ = fs::remove_file(self.attachment_path(space_id, id));
        }
    }

    /// Attachments of a task, or of the whole space.
    pub(super) fn list_attachments(
        &self,
        space_id: &str,
        task_id: Option<&str>,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Vec<LocalAttachment>> {
        let db = self.open_relational(load_key)?;
        let mut query = db
            .prepare(
                "SELECT id, task_id, name, content_type, size, duration_ms, created_at, thumbnail
                 FROM native_attachments
                 WHERE space_id = ?1 AND (?2 IS NULL OR task_id = ?2)
                 ORDER BY created_at, id",
            )
            .map_err(|_| STORE_ERROR)?;
        let rows = query
            .query_map(params![space_id, task_id], attachment_row)
            .map_err(|_| STORE_ERROR)?;
        rows.collect::<Result<_, _>>().map_err(|_| STORE_ERROR)
    }

    /// The file gets its final name inside the transaction that records it, so the cleanup never
    /// sees a finished file without a record.
    fn save_attachment(
        &self,
        space_id: &str,
        attachment: &LocalAttachment,
        contents: Vec<u8>,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Saved> {
        let mut db = self.open_relational(&load_key)?;
        let path = self.attachment_path(space_id, &attachment.id);
        let file = self.write_sealed(&path, space_id, &attachment.id, contents, &load_key)?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| STORE_ERROR)?;
        let has_task: bool = tx
            .query_row(
                "SELECT EXISTS (SELECT 1 FROM tasks
                 WHERE space_id = ?1 AND layer = 'working' AND id = ?2)",
                [space_id, &attachment.task_id],
                |row| row.get(0),
            )
            .map_err(|_| STORE_ERROR)?;
        if !has_task {
            return Ok(Saved::TaskMissing);
        }
        let inserted = tx
            .execute(
                "INSERT INTO native_attachments
                 (space_id, id, task_id, name, content_type, size, duration_ms, created_at, thumbnail)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT DO NOTHING",
                params![
                    space_id,
                    attachment.id,
                    attachment.task_id,
                    attachment.name,
                    attachment.content_type,
                    attachment.size,
                    attachment.duration_ms,
                    attachment.created_at,
                    attachment.thumbnail
                ],
            )
            .map_err(|_| STORE_ERROR)?;
        if inserted == 0 {
            return Ok(Saved::IdInUse);
        }
        count_added(&tx, space_id, &attachment.task_id).map_err(|_| STORE_ERROR)?;
        file.persist(&path).map_err(|_| WRITE_ERROR)?;
        tx.commit().map_err(|_| STORE_ERROR)?;
        Ok(Saved::Stored)
    }

    pub(super) fn open_attachment(
        &self,
        space_id: &str,
        id: &str,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Option<Vec<u8>>> {
        let db = self.open_relational(&load_key)?;
        let size: Option<u64> = db
            .query_row(
                "SELECT size FROM native_attachments WHERE space_id = ?1 AND id = ?2",
                [space_id, id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| STORE_ERROR)?;
        let Some(size) = size else {
            return Ok(None);
        };
        let contents = self.read_sealed(space_id, id, size, &load_key)?;
        Ok(Some(contents))
    }

    /// The file never changes, so the first thumbnail stays.
    fn set_thumbnail(
        &self,
        space_id: &str,
        id: &str,
        thumbnail: &str,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Option<LocalAttachment>> {
        self.open_relational(load_key)?
            .query_row(
                "UPDATE native_attachments SET thumbnail = coalesce(thumbnail, ?3)
                 WHERE space_id = ?1 AND id = ?2 AND content_type LIKE 'image/%'
                 RETURNING id, task_id, name, content_type, size, duration_ms, created_at, thumbnail",
                [space_id, id, thumbnail],
                attachment_row,
            )
            .optional()
            .map_err(|_| STORE_ERROR)
    }

    fn delete_attachment(
        &self,
        space_id: &str,
        id: &str,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<bool> {
        let mut db = self.open_relational(load_key)?;
        let tx = db.transaction().map_err(|_| STORE_ERROR)?;
        let task_id: Option<String> = tx
            .query_row(
                "DELETE FROM native_attachments WHERE space_id = ?1 AND id = ?2 RETURNING task_id",
                [space_id, id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| STORE_ERROR)?;
        if let Some(task_id) = &task_id {
            count_removed(&tx, space_id, task_id).map_err(|_| STORE_ERROR)?;
        }
        tx.commit().map_err(|_| STORE_ERROR)?;
        self.remove_attachment_files(&[(space_id.into(), id.into())]);
        Ok(task_id.is_some())
    }

    /// Removes files without a record, left by an interrupted write or deletion.
    pub(super) fn clean_attachments(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<()> {
        let root = self.directory.join(DIRECTORY);
        if !root.try_exists().map_err(|_| STORE_ERROR)? {
            return Ok(());
        }
        let mut db = self.open_relational(load_key)?;
        // Writers also take this lock to name a finished file.
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| STORE_ERROR)?;
        let known: HashSet<PathBuf> = tx
            .prepare(
                "SELECT space_id, id FROM native_attachments
                 UNION ALL SELECT space_id, id FROM attachment_copies WHERE state <> 'listed'",
            )
            .and_then(|mut query| {
                query
                    .query_map([], |row| {
                        let (space_id, id): (String, String) = (row.get(0)?, row.get(1)?);
                        Ok(self.attachment_path(&space_id, &id))
                    })?
                    .collect()
            })
            .map_err(|_| STORE_ERROR)?;
        for folder in fs::read_dir(&root).map_err(|_| STORE_ERROR)?.flatten() {
            let Ok(files) = fs::read_dir(folder.path()) else {
                continue;
            };
            for file in files.flatten() {
                let finished = file.file_name().to_str().is_some_and(is_uuid);
                let abandoned = || {
                    let modified = file.metadata().and_then(|metadata| metadata.modified());
                    modified.is_ok_and(|modified| {
                        SystemTime::now()
                            .duration_since(modified)
                            .is_ok_and(|age| age > UNFINISHED_AGE)
                    })
                };
                if !known.contains(&file.path()) && (finished || abandoned()) {
                    let _ = fs::remove_file(file.path());
                }
            }
            // Only succeeds for an empty folder.
            let _ = fs::remove_dir(folder.path());
        }
        Ok(())
    }
}

/// Runs a storage operation outside the interface thread.
pub(super) async fn blocking<T: Send + 'static>(
    store: &WorkspaceStore,
    run: impl FnOnce(&WorkspaceStore) -> StoreResult<T> + Send + 'static,
) -> Result<T, String> {
    let store = store.clone();
    tauri::async_runtime::spawn_blocking(move || run(&store))
        .await
        .map_err(|_| STORE_ERROR)?
        .map_err(String::from)
}

pub(super) fn decoded_header(request: &Request, name: &str) -> Option<String> {
    let value = request.headers().get(name)?.to_str().ok()?;
    Some(percent_decode_str(value).decode_utf8().ok()?.into_owned())
}

#[tauri::command]
pub async fn list_local_attachments(
    store: State<'_, WorkspaceStore>,
    space_id: String,
    task_id: String,
) -> Result<Vec<LocalAttachment>, String> {
    blocking(&store, move |store| {
        store.list_attachments(&space_id, Some(&task_id), |can_create| {
            store.storage_key(can_create)
        })
    })
    .await
}

/// The metadata was already validated by the interface and travels percent-encoded in a header.
#[tauri::command]
pub async fn save_local_attachment(
    store: State<'_, WorkspaceStore>,
    request: Request<'_>,
) -> Result<&'static str, String> {
    let space_id = decoded_header(&request, "x-space-id").ok_or(INVALID)?;
    let attachment: LocalAttachment = decoded_header(&request, "x-attachment")
        .and_then(|json| serde_json::from_str(&json).ok())
        .ok_or(INVALID)?;
    let contents = raw_body(request.body()).ok_or(INVALID)?;
    if !is_uuid(&attachment.id)
        || contents.len() > MAX_ATTACHMENT_BYTES
        || contents.len() as u64 != attachment.size
    {
        return Err(INVALID.into());
    }
    let saved = blocking(&store, move |store| {
        store.save_attachment(&space_id, &attachment, contents, |can_create| {
            store.storage_key(can_create)
        })
    })
    .await?;
    Ok(match saved {
        Saved::Stored => "stored",
        Saved::TaskMissing => "task-missing",
        Saved::IdInUse => "id-in-use",
    })
}

/// Answers with the file bytes, or with `null` when the attachment does not exist.
#[tauri::command]
pub async fn read_local_attachment(
    store: State<'_, WorkspaceStore>,
    space_id: String,
    id: String,
) -> Result<Response, String> {
    if !is_uuid(&id) {
        return Err(INVALID.into());
    }
    let contents = blocking(&store, move |store| {
        store.open_attachment(&space_id, &id, |can_create| store.storage_key(can_create))
    })
    .await?;
    Ok(Response::new(match contents {
        Some(contents) => InvokeResponseBody::Raw(contents),
        None => InvokeResponseBody::Json("null".into()),
    }))
}

#[tauri::command]
pub async fn set_local_thumbnail(
    store: State<'_, WorkspaceStore>,
    space_id: String,
    id: String,
    thumbnail: String,
) -> Result<Option<LocalAttachment>, String> {
    if !is_uuid(&id) || !valid_thumbnail(&thumbnail) {
        return Err(INVALID.into());
    }
    blocking(&store, move |store| {
        store.set_thumbnail(&space_id, &id, &thumbnail, |can_create| {
            store.storage_key(can_create)
        })
    })
    .await
}

#[tauri::command]
pub async fn delete_local_attachment(
    store: State<'_, WorkspaceStore>,
    space_id: String,
    id: String,
) -> Result<bool, String> {
    if !is_uuid(&id) {
        return Err(INVALID.into());
    }
    blocking(&store, move |store| {
        store.delete_attachment(&space_id, &id, |can_create| store.storage_key(can_create))
    })
    .await
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use serde_json::json;

    pub(in crate::workspace) const FIRST: &str = "0b6b7e0c-6f0e-4e59-9f0b-2a5f3f0f7a01";
    pub(in crate::workspace) const SECOND: &str = "0b6b7e0c-6f0e-4e59-9f0b-2a5f3f0f7a02";

    pub(in crate::workspace) fn key(_: bool) -> StoreResult<StoreKey> {
        Ok(Zeroizing::new([7; 32]))
    }

    pub(in crate::workspace) fn document(tasks: &[&str]) -> Value {
        let tasks: Vec<_> = tasks
            .iter()
            .map(|id| {
                json!({
                    "id": id, "projectId": "inbox", "sectionId": null, "parentId": null, "revision": 1,
                    "occurrenceId": null,
                    "data": {
                        "title": "Tarefa", "description": "", "priority": 4, "position": 0,
                        "createdAt": "2026-01-01T00:00:00Z", "completedAt": null,
                        "dueDate": null, "dueTime": null, "recurrenceRule": null
                    }
                })
            })
            .collect();
        json!({ "version": 1, "active": "local", "local": {
            "preferences": { "timezone": "UTC", "theme": "system" },
            "projects": [{
                "id": "inbox", "revision": 1, "isInbox": true,
                "data": { "name": "Inbox", "archived": false,
                    "view": { "layout": "list", "sortMode": "manual", "showCompleted": false } }
            }],
            "sections": [], "labels": [], "taskLabels": [], "occurrences": [], "tasks": tasks,
        }})
    }

    fn attachment(id: &str, task_id: &str, size: usize) -> LocalAttachment {
        LocalAttachment {
            id: id.into(),
            task_id: task_id.into(),
            name: "Contrato privado.pdf".into(),
            content_type: "application/pdf".into(),
            size: size as u64,
            duration_ms: None,
            created_at: "2026-01-01T00:00:00.000Z".into(),
            thumbnail: None,
        }
    }

    pub(in crate::workspace) fn store_with(tasks: &[&str]) -> (tempfile::TempDir, WorkspaceStore) {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(directory.path().into(), "app.feito.files.test".into());
        let workspace = document(tasks)["local"].take();
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(workspace)),
                },
                key,
            )
            .unwrap();
        (directory, store)
    }

    pub(in crate::workspace) fn save(
        store: &WorkspaceStore,
        id: &str,
        task_id: &str,
        contents: &[u8],
    ) -> Saved {
        let metadata = attachment(id, task_id, contents.len());
        store
            .save_attachment("inbox", &metadata, contents.to_vec(), key)
            .unwrap()
    }

    #[test]
    fn keeps_files_encrypted_and_reads_them_after_reopening() {
        let (directory, store) = store_with(&["task"]);
        assert_eq!(
            save(&store, FIRST, "task", b"conteudo privado"),
            Saved::Stored
        );
        assert_eq!(save(&store, SECOND, "task", b""), Saved::Stored);
        assert_eq!(save(&store, FIRST, "task", b"outro"), Saved::IdInUse);
        assert_eq!(
            save(&store, &FIRST.replace("7a01", "7a03"), "ausente", b"x"),
            Saved::TaskMissing
        );

        let path = store.attachment_path("inbox", FIRST);
        let sealed = fs::read(&path).unwrap();
        assert!(!sealed
            .windows(b"conteudo".len())
            .any(|part| part == b"conteudo"));
        // Refused files leave nothing behind.
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 2);

        let reopened = WorkspaceStore::new(directory.path().into(), "app.feito.files.test".into());
        assert_eq!(
            reopened.open_attachment("inbox", FIRST, key).unwrap(),
            Some(b"conteudo privado".to_vec())
        );
        assert_eq!(
            reopened.open_attachment("inbox", SECOND, key).unwrap(),
            Some(vec![])
        );
        assert_eq!(
            reopened
                .list_attachments("inbox", Some("task"), key)
                .unwrap(),
            [attachment(FIRST, "task", 16), attachment(SECOND, "task", 0)]
        );
        assert_eq!(reopened.open_attachment("outro", FIRST, key).unwrap(), None);
    }

    #[test]
    fn keeps_the_first_thumbnail() {
        let (_directory, store) = store_with(&["task"]);
        save(&store, FIRST, "task", b"pdf");
        let mut photo = attachment(SECOND, "task", 4);
        photo.content_type = "image/png".into();
        store
            .save_attachment("inbox", &photo, b"foto".to_vec(), key)
            .unwrap();
        photo.thumbnail = Some("/9j/AAAA".into());
        let set = |id, thumbnail| store.set_thumbnail("inbox", id, thumbnail, key).unwrap();
        assert_eq!(set(SECOND, "/9j/AAAA"), Some(photo.clone()));
        assert_eq!(set(SECOND, "/9j/BBBB"), Some(photo.clone()));
        assert_eq!(set(FIRST, "/9j/AAAA"), None);
        assert_eq!(
            store.list_attachments("inbox", Some("task"), key).unwrap(),
            [attachment(FIRST, "task", 3), photo]
        );
        assert!(valid_thumbnail("/9j/AA+/=="));
        assert!(!valid_thumbnail("iVBORw0KGgo="));
        assert!(!valid_thumbnail("/9j/\"><script>"));
    }

    #[test]
    fn refuses_altered_files_and_files_moved_between_attachments_or_spaces() {
        let (_directory, store) = store_with(&["task"]);
        save(&store, FIRST, "task", b"primeiro");
        save(&store, SECOND, "task", b"segundo!");
        let path = store.attachment_path("inbox", FIRST);
        let original = fs::read(&path).unwrap();

        fs::copy(store.attachment_path("inbox", SECOND), &path).unwrap();
        assert_eq!(store.open_attachment("inbox", FIRST, key), Err(READ_ERROR));
        let mut altered = original.clone();
        *altered.last_mut().unwrap() ^= 1;
        fs::write(&path, altered).unwrap();
        assert_eq!(store.open_attachment("inbox", FIRST, key), Err(READ_ERROR));
        fs::write(&path, &original[..20]).unwrap();
        assert_eq!(store.open_attachment("inbox", FIRST, key), Err(READ_ERROR));

        let other = space_key(&key(false).unwrap(), "remote:https://a.example:1").unwrap();
        assert_eq!(open_file(&other, FIRST, original), Err(READ_ERROR));
        assert_ne!(space_folder("inbox"), space_folder("inbox2"));
    }

    #[test]
    fn deletes_files_with_their_task_and_with_the_space() {
        let (_directory, store) = store_with(&["one", "two"]);
        save(&store, FIRST, "one", b"1");
        save(&store, SECOND, "two", b"2");
        let (first, second) = (
            store.attachment_path("inbox", FIRST),
            store.attachment_path("inbox", SECOND),
        );

        let two = document(&["two"])["local"].take();
        store
            .write_space_relational(
                Some(1),
                scoped::SpaceWrite::ReplaceLocal {
                    snapshot: scoped::snapshot_for_workspace(two),
                },
                key,
            )
            .unwrap();
        assert!(!first.exists());
        assert!(second.exists());

        store
            .write_space_relational(Some(2), scoped::SpaceWrite::DeleteLocal, key)
            .unwrap();
        assert!(!second.exists());
        assert_eq!(store.open_attachment("inbox", SECOND, key).unwrap(), None);
    }

    #[test]
    fn deletes_one_attachment_and_accepts_its_id_again() {
        let (_directory, store) = store_with(&["task"]);
        save(&store, FIRST, "task", b"antes");
        assert!(store.delete_attachment("inbox", FIRST, key).unwrap());
        assert!(!store.attachment_path("inbox", FIRST).exists());
        assert!(!store.delete_attachment("inbox", FIRST, key).unwrap());
        assert_eq!(save(&store, FIRST, "task", b"depois"), Saved::Stored);
        assert_eq!(
            store.open_attachment("inbox", FIRST, key).unwrap(),
            Some(b"depois".to_vec())
        );
    }

    #[test]
    fn counts_the_files_of_each_task_for_the_workspace() {
        let (_directory, store) = store_with(&["one", "two"]);
        let counts = || -> Vec<(String, i64)> {
            let db = store.open_relational(key).unwrap();
            let mut query = db
                .prepare(
                    "SELECT task_id, total FROM task_attachment_counts
                     WHERE space_id = 'inbox' AND layer = 'working' ORDER BY task_id",
                )
                .unwrap();
            let rows = query
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
                .unwrap();
            rows.collect::<Result<_, _>>().unwrap()
        };
        save(&store, FIRST, "one", b"1");
        save(&store, SECOND, "one", b"2");
        save(&store, FIRST, "two", b"repetido");
        assert_eq!(counts(), [("one".into(), 2)]);
        assert!(store.delete_attachment("inbox", FIRST, key).unwrap());
        assert_eq!(counts(), [("one".into(), 1)]);
        assert!(store.delete_attachment("inbox", SECOND, key).unwrap());
        assert!(counts().is_empty());

        // Files saved before the counts existed are counted when the workspace opens.
        save(&store, FIRST, "two", b"3");
        store
            .open_relational(key)
            .unwrap()
            .execute("DELETE FROM task_attachment_counts", [])
            .unwrap();
        assert_eq!(counts(), [("two".into(), 1)]);
    }

    #[test]
    fn removes_only_files_without_a_record_when_opening() {
        let (_directory, store) = store_with(&["task"]);
        store.clean_attachments(key).unwrap();
        save(&store, FIRST, "task", b"fica");
        let kept = store.attachment_path("inbox", FIRST);
        let interrupted = kept.with_file_name(SECOND);
        fs::write(&interrupted, b"sobra").unwrap();
        // Another process may still be writing it.
        let writing = kept.with_file_name(".tmpAbc");
        fs::write(&writing, b"parcial").unwrap();
        let old = kept.with_file_name(".tmpDef");
        let file = fs::File::create(&old).unwrap();
        file.set_modified(SystemTime::now() - UNFINISHED_AGE * 2)
            .unwrap();
        let abandoned = store.attachment_path("espaco-antigo", SECOND);
        fs::create_dir_all(abandoned.parent().unwrap()).unwrap();
        fs::write(&abandoned, b"sobra").unwrap();

        store.clean_attachments(key).unwrap();

        assert!(kept.exists() && writing.exists());
        assert!(!interrupted.exists() && !old.exists());
        assert!(!abandoned.parent().unwrap().exists());
    }

    #[test]
    fn sets_the_files_aside_with_a_database_that_no_longer_opens() {
        let (directory, store) = store_with(&["task"]);
        save(&store, FIRST, "task", b"recuperavel");
        let sealed = fs::read(store.attachment_path("inbox", FIRST)).unwrap();

        store
            .archive_unreadable(|_| Err(KEY_MISSING_ERROR))
            .unwrap();
        let empty = document(&[])["local"].take();
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(empty)),
                },
                key,
            )
            .unwrap();
        store.clean_attachments(key).unwrap();

        let recovery = fs::read_dir(directory.path().join("recovery"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let archived = recovery
            .join(DIRECTORY)
            .join(space_folder("inbox"))
            .join(FIRST);
        assert_eq!(fs::read(archived).unwrap(), sealed);
    }
}
