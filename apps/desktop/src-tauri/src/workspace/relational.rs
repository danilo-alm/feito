use super::*;
use hkdf::Hkdf;
use rusqlite::{params, ErrorCode, TransactionBehavior};
use sha2::Sha256;
use std::{
    fmt::Write,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

const MIGRATIONS: &[&str] = &[
    include_str!("../../../../../packages/core/sqlite/migrations/001-schema.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/002-postponements.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/003-time-format.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/004-profile.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/005-attachment-counts.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/006-deadline.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/007-task-drafts.sql"),
    include_str!("../../../../../packages/core/sqlite/migrations/008-duration.sql"),
];
const DATABASE: &str = "feito-workspace.sqlite3";
const LEGACY_DATABASE: &str = "feito-relational.sqlite3";
const RECOVERY_DIRECTORY: &str = "recovery";
fn connect(path: &Path, root: &StoreKey) -> StoreResult<Connection> {
    let mut key = Zeroizing::new([0; 32]);
    Hkdf::<Sha256>::new(None, &root[..])
        .expand(b"Feito/SQLCipher/workspaces/v1", &mut key[..])
        .map_err(|_| KEY_ERROR)?;
    let mut literal = Zeroizing::new(String::with_capacity(67));
    literal.push_str("x'");
    for byte in key.iter() {
        write!(&mut *literal, "{byte:02x}").map_err(|_| KEY_ERROR)?;
    }
    literal.push('\'');
    let db = Connection::open(path).map_err(|_| STORE_ERROR)?;
    // SQLCipher consumes the byte slice during the call. The key never becomes part of SQL text.
    let result = unsafe {
        rusqlite::ffi::sqlite3_key(db.handle(), literal.as_ptr().cast(), literal.len() as i32)
    };
    if result != rusqlite::ffi::SQLITE_OK {
        return Err(KEY_ERROR);
    }
    db.busy_timeout(Duration::from_secs(5))
        .map_err(|_| STORE_ERROR)?;
    db.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))
        .map_err(|error| match error.sqlite_error_code() {
            // Only a wrong key or a damaged file. A busy or failing disk is not a lost workspace.
            Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => DECRYPTION_ERROR,
            _ => STORE_ERROR,
        })?;
    db.execute_batch(
        "PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;
         PRAGMA temp_store = MEMORY; PRAGMA synchronous = FULL;",
    )
    .map_err(|_| STORE_ERROR)?;
    Ok(db)
}

impl WorkspaceStore {
    /// Serializes key creation, migrations and recovery across app processes.
    pub(super) fn lock_initialization(&self) -> StoreResult<fs::File> {
        self.create_directory()?;
        let initialization = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.directory.join("feito-workspace.lock"))
            .map_err(|_| STORE_ERROR)?;
        initialization.lock().map_err(|_| STORE_ERROR)?;
        Ok(initialization)
    }

    pub(super) fn open_relational(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Connection> {
        let _initialization = self.lock_initialization()?;
        let db = self.open_locked(load_key)?;
        attachments::create_table(&db)
            .and_then(|()| db.execute_batch(copies::TABLES))
            .map_err(|_| STORE_ERROR)?;
        Ok(db)
    }

    /// Moves the databases into a recovery folder, only when the key is gone or cannot open them.
    /// Nothing is deleted: restoring the key and the files brings the workspace back.
    pub(super) fn archive_unreadable(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<()> {
        let _initialization = self.lock_initialization()?;
        match self.open_locked(load_key) {
            // The data opens again, for instance after the key was restored. Keep it in place.
            Ok(_) => Ok(()),
            Err(KEY_MISSING_ERROR | DEV_KEY_MISSING_ERROR | DECRYPTION_ERROR) => {
                self.archive_databases()
            }
            Err(error) => Err(error),
        }
    }

    fn archive_databases(&self) -> StoreResult<()> {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| STORE_ERROR)?
            .as_millis();
        let recovery = self.directory.join(RECOVERY_DIRECTORY);
        private_directory()
            .recursive(true)
            .create(&recovery)
            .map_err(|_| STORE_ERROR)?;
        // Fails instead of reusing a folder, so an earlier copy is never overwritten.
        let archive = recovery.join(stamp.to_string());
        private_directory()
            .create(&archive)
            .map_err(|_| STORE_ERROR)?;
        // The files go first: without their records, the new database would discard them.
        // Journals move before their database, so none is left to apply to a new file.
        let names = ["-journal", "-wal", "-shm", ""].map(|suffix| format!("{DATABASE}{suffix}"));
        let mut moved = Vec::new();
        // The recovery code keeps opening the old files, so its file goes along.
        for name in std::iter::once(attachments::DIRECTORY.to_owned())
            .chain(names)
            .chain([recovery::FILE.to_owned()])
        {
            let source = self.directory.join(&name);
            let result = source.try_exists().and_then(|exists| {
                if exists {
                    fs::rename(&source, archive.join(&name))?;
                    moved.push(name.clone());
                }
                Ok(())
            });
            if result.is_err() {
                for name in moved.iter().rev() {
                    // Best effort: whatever cannot return stays safe in the recovery folder.
                    let _ = fs::rename(archive.join(name), self.directory.join(name));
                }
                return Err(STORE_ERROR);
            }
        }
        Ok(())
    }

    fn archive_legacy_database(&self) -> StoreResult<()> {
        let names =
            ["-journal", "-wal", "-shm", ""].map(|suffix| format!("{LEGACY_DATABASE}{suffix}"));
        let mut present = Vec::new();
        for name in names {
            if self
                .directory
                .join(&name)
                .try_exists()
                .map_err(|_| STORE_ERROR)?
            {
                present.push(name);
            }
        }
        if present.is_empty() {
            return Ok(());
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| STORE_ERROR)?
            .as_millis();
        let recovery = self.directory.join(RECOVERY_DIRECTORY);
        private_directory()
            .recursive(true)
            .create(&recovery)
            .map_err(|_| STORE_ERROR)?;
        let archive = recovery.join(stamp.to_string());
        private_directory()
            .create(&archive)
            .map_err(|_| STORE_ERROR)?;
        let mut moved = Vec::new();
        for name in present {
            let source = self.directory.join(&name);
            if fs::rename(&source, archive.join(&name)).is_err() {
                for prev in moved.iter().rev() {
                    let _ = fs::rename(archive.join(prev), self.directory.join(prev));
                }
                return Err(STORE_ERROR);
            }
            moved.push(name);
        }
        let _ = fs::remove_file(self.directory.join("feito-relational.lock"));
        Ok(())
    }

    pub(super) fn open_locked(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Connection> {
        self.archive_legacy_database()?;
        let path = self.directory.join(DATABASE);
        let key = load_key(!path.try_exists().map_err(|_| STORE_ERROR)?)?;
        let mut db = connect(&path, &key)?;
        let version: usize = db
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|_| STORE_ERROR)?;
        if version == MIGRATIONS.len() {
            return Ok(db);
        }
        {
            let tx = db
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| STORE_ERROR)?;
            let version: usize = tx
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .map_err(|_| STORE_ERROR)?;
            let remaining = MIGRATIONS.get(version..).ok_or(NEWER_VERSION_ERROR)?;
            if version == 0
                && tx
                    .query_row("SELECT count(*) FROM sqlite_schema", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .map_err(|_| STORE_ERROR)?
                    != 0
            {
                return Err(STORE_ERROR);
            }
            for sql in remaining {
                tx.execute_batch(sql).map_err(|_| STORE_ERROR)?;
            }
            if !remaining.is_empty() {
                tx.execute_batch(
                    "CREATE TABLE IF NOT EXISTS native_sessions (origin TEXT PRIMARY KEY, cookie BLOB NOT NULL) STRICT;",
                )
                .map_err(|_| STORE_ERROR)?;
                tx.pragma_update(None, "user_version", MIGRATIONS.len())
                    .map_err(|_| STORE_ERROR)?;
            }
            tx.commit().map_err(|_| STORE_ERROR)?;
        }
        Ok(db)
    }

    pub(super) fn read_meta_relational(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Option<Value>> {
        let db = self.open_relational(load_key)?;
        scoped::read_meta(&db).map_err(|_| STORE_ERROR)
    }

    pub(super) fn write_space_relational(
        &self,
        expected: Option<i64>,
        update: scoped::SpaceWrite,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Value> {
        let mut db = self.open_relational(load_key)?;
        let Some((meta, removed)) =
            scoped::write_space(&mut db, expected, update).map_err(|_| STORE_ERROR)?
        else {
            return Err(SAVE_CONFLICT);
        };
        self.remove_attachment_files(&removed);
        Ok(meta)
    }

    pub(super) fn read_relational_session(
        &self,
        origin: &str,
    ) -> StoreResult<Option<Zeroizing<Vec<u8>>>> {
        let db = self.open_relational(|can_create| self.storage_key(can_create))?;
        db.query_row(
            "SELECT cookie FROM native_sessions WHERE origin = ?1",
            [origin],
            |row| row.get::<_, Vec<u8>>(0),
        )
        .optional()
        .map(|cookie| cookie.map(Zeroizing::new))
        .map_err(|_| STORE_ERROR)
    }

    pub(super) fn write_relational_session(
        &self,
        origin: &str,
        value: Option<&[u8]>,
    ) -> StoreResult<()> {
        let db = self.open_relational(|can_create| self.storage_key(can_create))?;
        if let Some(value) = value {
            db.execute(
                "INSERT INTO native_sessions (origin, cookie) VALUES (?1, ?2)
                 ON CONFLICT (origin) DO UPDATE SET cookie = excluded.cookie",
                params![origin, value],
            )
            .map_err(|_| STORE_ERROR)?;
        } else {
            db.execute("DELETE FROM native_sessions WHERE origin = ?1", [origin])
                .map_err(|_| STORE_ERROR)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn dev_store_reopens_with_its_file_key_and_refuses_to_replace_a_lost_key() {
        let dir = tempfile::tempdir().unwrap();
        let open_store = || WorkspaceStore::new_dev(dir.path().into());
        let store = open_store();
        store
            .open_relational(|can_create| store.storage_key(can_create))
            .unwrap();

        let key = dir.path().join("workspace.key");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&key).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        let store = open_store();
        store
            .open_relational(|can_create| store.storage_key(can_create))
            .unwrap();

        fs::remove_file(&key).unwrap();
        let store = open_store();
        assert_eq!(
            store
                .open_relational(|can_create| store.storage_key(can_create))
                .err(),
            Some(DEV_KEY_MISSING_ERROR)
        );
        assert!(!key.exists());
    }

    fn key(_: bool) -> StoreResult<StoreKey> {
        Ok(Zeroizing::new([7; 32]))
    }

    fn workspace() -> Value {
        json!({
            "preferences": { "timezone": "UTC", "theme": "system" },
            "projects": [{
                "id": "inbox", "revision": 1, "isInbox": true,
                "data": { "name": "Inbox", "archived": false, "view": { "layout": "list", "sortMode": "manual", "showCompleted": false } }
            }],
            "sections": [], "labels": [], "taskLabels": [], "occurrences": [], "tasks": [],
        })
    }

    fn store_at(directory: &Path) -> WorkspaceStore {
        WorkspaceStore::new(directory.to_path_buf(), "app.feito.sqlite.test".into())
    }

    fn init_local(store: &WorkspaceStore) {
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(workspace())),
                },
                key,
            )
            .unwrap();
    }

    fn missing_key(can_create: bool) -> StoreResult<StoreKey> {
        assert!(!can_create, "existing data must never receive a new key");
        Err(KEY_MISSING_ERROR)
    }

    fn archived(directory: &Path) -> std::path::PathBuf {
        let mut entries = fs::read_dir(directory.join(RECOVERY_DIRECTORY)).unwrap();
        let archive = entries.next().unwrap().unwrap().path();
        assert!(entries.next().is_none());
        archive
    }

    #[test]
    fn sets_aside_the_database_when_the_key_is_gone_and_starts_empty() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path();
        let store = store_at(path);
        init_local(&store);
        fs::write(path.join(format!("{DATABASE}-journal")), b"journal").unwrap();
        let relational = fs::read(path.join(DATABASE)).unwrap();
        assert_eq!(
            store.read_meta_relational(missing_key).err(),
            Some(KEY_MISSING_ERROR)
        );

        store.archive_unreadable(missing_key).unwrap();

        let archive = archived(path);
        assert_eq!(fs::read(archive.join(DATABASE)).unwrap(), relational);
        assert!(archive.join(format!("{DATABASE}-journal")).exists());
        assert!(!path.join(DATABASE).exists());
        assert!(!path.join(format!("{DATABASE}-journal")).exists());
        let fresh = store
            .read_meta_relational(|can_create| {
                assert!(can_create);
                Ok(Zeroizing::new([8; 32]))
            })
            .unwrap();
        assert!(fresh.is_none());
        // The copy still opens once the original key and files are back.
        let restored = tempfile::tempdir().unwrap();
        fs::copy(archive.join(DATABASE), restored.path().join(DATABASE)).unwrap();
        let loaded = store_at(restored.path())
            .read_meta_relational(key)
            .unwrap()
            .unwrap();
        assert_eq!(loaded["localId"], "inbox");
    }

    #[test]
    fn sets_aside_data_that_the_vault_key_cannot_open() {
        let directory = tempfile::tempdir().unwrap();
        let store = store_at(directory.path());
        init_local(&store);
        let wrong = |_| Ok(Zeroizing::new([8; 32]));
        assert_eq!(
            store.read_meta_relational(wrong).err(),
            Some(DECRYPTION_ERROR)
        );

        store.archive_unreadable(wrong).unwrap();

        assert!(archived(directory.path()).join(DATABASE).exists());
        assert!(store.read_meta_relational(wrong).unwrap().is_none());
    }

    #[test]
    fn keeps_data_that_opens_or_may_open_later() {
        let directory = tempfile::tempdir().unwrap();
        let store = store_at(directory.path());
        init_local(&store);

        store.archive_unreadable(key).unwrap();
        assert_eq!(
            store.archive_unreadable(|_| Err(KEY_ERROR)).err(),
            Some(KEY_ERROR)
        );

        assert!(!directory.path().join(RECOVERY_DIRECTORY).exists());
        assert!(store.read_meta_relational(key).unwrap().is_some());
    }

    #[test]
    fn keeps_data_written_by_a_newer_version() {
        let directory = tempfile::tempdir().unwrap();
        let store = store_at(directory.path());
        init_local(&store);
        store
            .open_relational(key)
            .unwrap()
            .pragma_update(None, "user_version", MIGRATIONS.len() + 1)
            .unwrap();

        assert_eq!(
            store.read_meta_relational(key).err(),
            Some(NEWER_VERSION_ERROR)
        );
        assert_eq!(
            store.archive_unreadable(key).err(),
            Some(NEWER_VERSION_ERROR)
        );
        assert!(directory.path().join(DATABASE).exists());
        assert!(!directory.path().join(RECOVERY_DIRECTORY).exists());
    }

    #[test]
    fn keeps_data_behind_a_storage_failure() {
        let directory = tempfile::tempdir().unwrap();
        let store = store_at(directory.path());
        // SQLite cannot open a directory: a disk problem, not a lost key.
        fs::create_dir(directory.path().join(DATABASE)).unwrap();

        assert_eq!(store.archive_unreadable(key).err(), Some(STORE_ERROR));
        assert!(directory.path().join(DATABASE).exists());
        assert!(!directory.path().join(RECOVERY_DIRECTORY).exists());
    }

    #[test]
    fn names_each_open_failure_for_the_interface() {
        for (message, code) in [
            (KEY_MISSING_ERROR, "key-missing"),
            (KEY_ERROR, "vault-unavailable"),
            (DECRYPTION_ERROR, "unreadable"),
            (NEWER_VERSION_ERROR, "newer-version"),
            (WRONG_CODE_ERROR, "wrong-code"),
            (DAMAGED_ERROR, "damaged"),
            (STORE_ERROR, "storage"),
        ] {
            assert_eq!(
                serde_json::to_value(OpenFailure::from(message)).unwrap(),
                json!({ "code": code, "message": message })
            );
        }
    }

    #[test]
    fn stores_task_comments_and_removes_them_with_their_task() {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(
            directory.path().to_path_buf(),
            "app.feito.sqlite.test".into(),
        );
        let mut local = workspace();
        local["tasks"] = json!([{
            "id": "task", "revision": 1, "projectId": "inbox", "sectionId": null, "parentId": null,
            "occurrenceId": null,
            "data": { "title": "Commented", "description": "", "priority": 4, "position": 0,
                "createdAt": "2026-11-22T00:00:00Z", "completedAt": null, "dueDate": null,
                "dueTime": null, "recurrenceRule": null }
        }]);
        local["comments"] = json!([{
            "id": "comment", "taskId": "task", "revision": 2,
            "data": { "body": "Synthetic note", "createdAt": "2026-11-22T00:00:00Z",
                "editedAt": "2026-11-22T01:00:00Z" }
        }]);
        let expected_comments = local["comments"].clone();
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(local)),
                },
                key,
            )
            .unwrap();
        let db = store.open_relational(key).unwrap();
        let layer = scoped::read_layer(
            &db,
            &scoped::Selection {
                space_id: "inbox".into(),
                epoch: String::new(),
                generation: 1,
            },
            "working",
        )
        .unwrap()
        .unwrap();
        assert_eq!(layer["comments"], expected_comments);
        drop(db);

        let mut without_task = workspace();
        without_task["tasks"] = json!([]);
        store
            .write_space_relational(
                Some(1),
                scoped::SpaceWrite::ReplaceLocal {
                    snapshot: scoped::snapshot_for_workspace(without_task),
                },
                key,
            )
            .unwrap();
        let db = store.open_relational(key).unwrap();
        let count: i64 = db
            .query_row("SELECT count(*) FROM task_comments", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn stores_focus_sessions_and_removes_the_ones_left_out() {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(
            directory.path().to_path_buf(),
            "app.feito.sqlite.test".into(),
        );
        let session = |id: &str, ended: serde_json::Value| {
            json!({
                "id": id, "revision": 2,
                "data": { "scope": { "kind": "free" },
                    "settings": { "focusMinutes": 25, "breakMinutes": 5, "longBreakMinutes": 15,
                        "longBreakEvery": 4 },
                    "startedAt": "2026-11-22T10:00:00Z", "endedAt": ended.clone(), "note": "",
                    "segments": [{ "phase": "focus", "startedAt": "2026-11-22T10:00:00Z",
                        "endedAt": ended, "pausedAt": null, "pausedMs": 0 }] }
            })
        };
        let mut local = workspace();
        local["focusSessions"] = json!([
            session("first", json!("2026-11-22T10:25:00Z")),
            session("second", json!(null))
        ]);
        let initial_sessions = local["focusSessions"].clone();
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(local.clone())),
                },
                key,
            )
            .unwrap();
        let db = store.open_relational(key).unwrap();
        let loaded = scoped::read_layer(
            &db,
            &scoped::Selection {
                space_id: "inbox".into(),
                epoch: String::new(),
                generation: 1,
            },
            "working",
        )
        .unwrap()
        .unwrap();
        assert_eq!(loaded["focusSessions"], initial_sessions);
        drop(db);

        local["focusSessions"] = json!([session("second", json!("2026-11-22T10:30:00Z"))]);
        store
            .write_space_relational(
                Some(1),
                scoped::SpaceWrite::ReplaceLocal {
                    snapshot: scoped::snapshot_for_workspace(local),
                },
                key,
            )
            .unwrap();
        let db = store.open_relational(key).unwrap();
        let count: i64 = db
            .query_row("SELECT count(*) FROM focus_sessions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn merges_a_change_into_the_unsent_operation_atomically() {
        let directory = tempfile::tempdir().unwrap();
        let store = WorkspaceStore::new(
            directory.path().to_path_buf(),
            "app.feito.sqlite.test".into(),
        );
        let mut db = store.open_relational(key).unwrap();
        db.execute_batch(include_str!(
            "../../../../../scripts/sqlite-proof/relational-fixture.sql"
        ))
        .unwrap();
        let edit = |generation: i64, title: &str, revision: i64, amend: bool| {
            let op = json!({
                "id": "op", "method": "PATCH", "path": "/tasks/task",
                "body": { "title": title, "revision": 1 },
                "authoredAt": format!("2026-11-22T00:00:{generation}Z")
            });
            serde_json::from_value::<scoped::ChangesCommit>(json!({
                "selection": { "spaceId": "remote", "epoch": "epoch", "generation": generation },
                "changes": {
                    "product": {
                        "projects": { "upsert": [], "remove": [] },
                        "sections": { "upsert": [], "remove": [] },
                        "tasks": {
                            "upsert": [{
                                "id": "task", "revision": revision, "projectId": "project", "sectionId": null,
                                "parentId": null, "occurrenceId": null,
                                "data": { "title": title, "description": "", "priority": 4, "position": 0,
                                    "createdAt": "2026-11-22T00:00:00Z", "completedAt": null, "dueDate": null,
                                    "dueTime": null, "recurrenceRule": null }
                            }],
                            "remove": []
                        },
                        "labels": { "upsert": [], "remove": [] },
                        "taskLabels": { "upsert": [], "remove": [] },
                        "occurrences": {}
                    }
                },
                "queue": if amend { json!({ "kind": "amend", "operation": op }) } else { json!({ "kind": "append", "operation": op }) },
                "touched": { "tasks": ["task"] }
            }))
            .unwrap()
        };
        let state = |db: &Connection| -> (String, i64, String, i64, i64) {
            db.query_row(
                "SELECT title, revision, body ->> '$.title', sent, (SELECT count(*) FROM pending_operations)
                 FROM tasks JOIN pending_operations USING (space_id) WHERE space_id = 'remote' AND layer = 'working'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .unwrap()
        };
        scoped::commit_changes(&mut db, edit(12, "First", 2, false)).unwrap();
        assert_eq!(
            scoped::commit_changes(&mut db, edit(13, "Second", 2, true))
                .unwrap()
                .0,
            scoped::CommitOutcome::Applied { generation: 14 }
        );
        let merged = ("Second".to_string(), 2, "Second".to_string(), 0, 1);
        assert_eq!(state(&db), merged);

        db.execute_batch(
            "CREATE TEMP TRIGGER fail_queue BEFORE UPDATE ON pending_operations BEGIN SELECT RAISE(ABORT, 'forced'); END;",
        )
        .unwrap();
        assert!(scoped::commit_changes(&mut db, edit(14, "Lost", 2, true)).is_err());
        assert_eq!(state(&db), merged);
        db.execute_batch("DROP TRIGGER fail_queue").unwrap();

        let selection = |generation: i64| scoped::Selection {
            space_id: "remote".into(),
            epoch: "epoch".into(),
            generation,
        };
        assert_eq!(
            scoped::mark_sent(&mut db, &selection(13), "op").unwrap(),
            None
        );
        assert_eq!(
            scoped::mark_sent(&mut db, &selection(14), "op").unwrap(),
            Some(15)
        );
        // Once sent, the content no longer changes.
        assert!(scoped::commit_changes(&mut db, edit(15, "Late", 2, true)).is_err());
        assert_eq!(
            state(&db),
            ("Second".to_string(), 2, "Second".to_string(), 1, 1)
        );
    }

    #[test]
    fn updates_and_reopens_the_native_profile_and_session() {
        let directory = tempfile::tempdir().unwrap();
        let reopen = || WorkspaceStore::new_dev(directory.path().to_path_buf());
        let store = reopen();
        let load_key = |can_create| store.storage_key(can_create);
        let origin = "https://example.invalid";
        let remote_id = format!("remote:{origin}:account");
        let snap = scoped::snapshot_for_workspace(workspace());
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(snap.clone()),
                },
                load_key,
            )
            .unwrap();
        store
            .write_space_relational(
                Some(1),
                scoped::SpaceWrite::ConnectServer {
                    id: remote_id.clone(),
                    origin: origin.into(),
                    user_id: "account".into(),
                    email: "account@example.invalid".into(),
                    cursor: 7,
                    snapshot: Some(snap),
                    remove_origin: None,
                },
                load_key,
            )
            .unwrap();
        store
            .write_session(origin, Some(b"synthetic-cookie"))
            .unwrap();
        let store = reopen();
        let load_key = |can_create| store.storage_key(can_create);
        let initial = store.read_meta_relational(load_key).unwrap().unwrap();
        assert_eq!(initial["generation"], 2);
        assert_eq!(initial["remotes"][0]["cursor"], 7);
        assert_eq!(initial["remotes"][0]["syncPaused"], false);
        assert_eq!(
            &store.read_session(origin).unwrap().unwrap()[..],
            b"synthetic-cookie"
        );
        assert!(store
            .read_session("https://other.invalid")
            .unwrap()
            .is_none());
        assert!(!fs::read(directory.path().join(DATABASE))
            .unwrap()
            .windows(b"synthetic-cookie".len())
            .any(|bytes| bytes == b"synthetic-cookie"));

        assert_eq!(
            store
                .write_space_relational(
                    Some(0),
                    scoped::SpaceWrite::SetSyncPaused {
                        origin: origin.into(),
                        paused: true,
                    },
                    load_key,
                )
                .err(),
            Some(SAVE_CONFLICT)
        );
        let paused = store
            .write_space_relational(
                Some(2),
                scoped::SpaceWrite::SetSyncPaused {
                    origin: origin.into(),
                    paused: true,
                },
                load_key,
            )
            .unwrap();
        assert_eq!(paused["remotes"][0]["syncPaused"], true);
        let resumed = store
            .write_space_relational(
                Some(3),
                scoped::SpaceWrite::SetSyncPaused {
                    origin: origin.into(),
                    paused: false,
                },
                load_key,
            )
            .unwrap();
        assert_eq!(resumed["remotes"][0]["syncPaused"], false);
        store.write_session(origin, None).unwrap();
        assert!(reopen().read_session(origin).unwrap().is_none());
        assert_eq!(
            store
                .read_meta_relational(|_| Ok(Zeroizing::new([9; 32])))
                .err(),
            Some(DECRYPTION_ERROR)
        );
    }

    #[test]
    fn archives_legacy_database_into_recovery_and_opens_new_schema() {
        let directory = tempfile::tempdir().unwrap();
        let legacy = directory.path().join(LEGACY_DATABASE);
        let legacy_wal = directory.path().join(format!("{LEGACY_DATABASE}-wal"));
        fs::write(&legacy, b"legacy-db-bytes").unwrap();
        fs::write(&legacy_wal, b"legacy-wal-bytes").unwrap();

        let store = WorkspaceStore::new(directory.path().to_path_buf(), "feito-test".into());
        let load_key = |_: bool| Ok(Zeroizing::new([7; 32]));
        let db = store.open_relational(load_key).unwrap();
        let views_and_triggers: i64 = db
            .query_row(
                "SELECT count(*) FROM sqlite_schema WHERE type IN ('view', 'trigger')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(views_and_triggers, 0);
        assert!(!legacy.exists());
        assert!(!legacy_wal.exists());
        assert!(directory.path().join(DATABASE).exists());

        let recovery_dir = directory.path().join(RECOVERY_DIRECTORY);
        let entries: Vec<_> = fs::read_dir(&recovery_dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        assert_eq!(entries.len(), 1);
        assert_eq!(
            fs::read(entries[0].join(LEGACY_DATABASE)).unwrap(),
            b"legacy-db-bytes"
        );
        assert_eq!(
            fs::read(entries[0].join(format!("{LEGACY_DATABASE}-wal"))).unwrap(),
            b"legacy-wal-bytes"
        );
    }
}
