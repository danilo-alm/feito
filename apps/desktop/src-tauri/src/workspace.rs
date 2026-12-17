use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};

use chacha20poly1305::{
    aead::{
        rand_core::{OsRng, RngCore},
        Aead, KeyInit, Payload,
    },
    XChaCha20Poly1305, XNonce,
};
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use tauri::State;
use zeroize::Zeroizing;

pub mod attachments;
pub mod backup;
pub mod copies;
pub mod drafts;
#[cfg(all(test, feature = "sqlite-proof"))]
mod product_benchmark;
pub mod recovery;
mod relational;
mod scoped;

const STORE_ERROR: &str = "Não foi possível acessar os dados locais.";
const KEY_ERROR: &str = "Não foi possível acessar a chave do Feito no cofre do sistema.";
const KEY_MISSING_ERROR: &str = "A chave do Feito não foi encontrada no cofre do sistema.";
const DEV_KEY_MISSING_ERROR: &str = "O arquivo da chave do Feito Dev não foi encontrado.";
const DECRYPTION_ERROR: &str = "Não foi possível desbloquear os dados locais do Feito.";
const NEWER_VERSION_ERROR: &str = "Os dados locais foram gravados por outra versão do Feito.";
const WRONG_CODE_ERROR: &str = "Este código não abre estes dados.";
const DAMAGED_ERROR: &str = "Os arquivos dos dados locais estão danificados.";
const SAVE_CONFLICT: &str = "Os dados locais mudaram em outra janela. Recarregue e tente de novo.";
const NONCE_BYTES: usize = 24;
const KEY_ENTRY: &str = "workspace-v1";
const DEV_KEY_FILE: &str = "workspace.key";

type StoreKey = Zeroizing<[u8; 32]>;
type StoreResult<T> = Result<T, &'static str>;

/// Why the local data did not open. The interface uses the code to decide what to offer.
#[derive(Debug, Serialize)]
pub struct OpenFailure {
    code: &'static str,
    message: &'static str,
}

impl From<&'static str> for OpenFailure {
    fn from(message: &'static str) -> Self {
        let code = match message {
            KEY_MISSING_ERROR | DEV_KEY_MISSING_ERROR => "key-missing",
            KEY_ERROR => "vault-unavailable",
            DECRYPTION_ERROR => "unreadable",
            NEWER_VERSION_ERROR => "newer-version",
            WRONG_CODE_ERROR => "wrong-code",
            DAMAGED_ERROR => "damaged",
            _ => "storage",
        };
        Self { code, message }
    }
}

#[derive(Clone)]
pub struct WorkspaceStore {
    directory: PathBuf,
    credential_service: Option<String>,
    // Reuse the key across reads and writes to avoid repeated system prompts in packaged builds.
    key_cache: Arc<Mutex<Option<StoreKey>>>,
}

impl WorkspaceStore {
    pub fn new(directory: PathBuf, credential_service: String) -> Self {
        Self::with_credential_service(directory, Some(credential_service))
    }

    pub fn new_dev(directory: PathBuf) -> Self {
        Self::with_credential_service(directory, None)
    }

    fn with_credential_service(directory: PathBuf, credential_service: Option<String>) -> Self {
        Self {
            directory,
            credential_service,
            key_cache: Arc::default(),
        }
    }

    fn credential_service(&self) -> Option<&str> {
        self.credential_service.as_deref()
    }

    fn storage_key(&self, can_create: bool) -> StoreResult<StoreKey> {
        let mut cached = self.key_cache.lock().map_err(|_| KEY_ERROR)?;
        if let Some(key) = cached.as_ref() {
            return Ok(key.clone());
        }
        let key = match self.credential_service() {
            Some(service) => system_key(service, can_create)?,
            None => dev_key(&self.directory, can_create)?,
        };
        *cached = Some(key.clone());
        Ok(key)
    }

    fn forget_key(&self) -> StoreResult<()> {
        self.key_cache.lock().map_err(|_| KEY_ERROR)?.take();
        Ok(())
    }

    fn create_directory(&self) -> StoreResult<()> {
        private_directory()
            .recursive(true)
            .create(&self.directory)
            .map_err(|_| STORE_ERROR)
    }

    /// Reads a server session cookie. Sessions live in the local database, encrypted with the
    /// same system-vault key as the workspace, so the vault is unlocked once for both.
    pub fn read_session(&self, origin: &str) -> StoreResult<Option<Zeroizing<Vec<u8>>>> {
        self.read_relational_session(origin)
    }

    /// Stores a server session cookie, or removes it when `value` is `None`.
    pub fn write_session(&self, origin: &str, value: Option<&[u8]>) -> StoreResult<()> {
        self.write_relational_session(origin, value)
    }
}

pub fn private_directory() -> fs::DirBuilder {
    #[allow(unused_mut)]
    let mut directory = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        directory.mode(0o700);
    }
    directory
}

fn seal(key: &StoreKey, aad: &[u8], plaintext: &[u8]) -> StoreResult<Vec<u8>> {
    let mut nonce = [0; NONCE_BYTES];
    OsRng.try_fill_bytes(&mut nonce).map_err(|_| STORE_ERROR)?;
    let mut sealed = nonce.to_vec();
    sealed.extend(
        cipher(key)?
            .encrypt(
                XNonce::from_slice(&nonce),
                Payload {
                    msg: plaintext,
                    aad,
                },
            )
            .map_err(|_| STORE_ERROR)?,
    );
    Ok(sealed)
}

fn open_sealed(key: &StoreKey, aad: &[u8], sealed: &[u8]) -> StoreResult<Zeroizing<Vec<u8>>> {
    if sealed.len() <= NONCE_BYTES {
        return Err(DECRYPTION_ERROR);
    }
    let (nonce, ciphertext) = sealed.split_at(NONCE_BYTES);
    cipher(key)?
        .decrypt(
            XNonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| DECRYPTION_ERROR)
}

fn cipher(key: &StoreKey) -> StoreResult<XChaCha20Poly1305> {
    XChaCha20Poly1305::new_from_slice(&key[..]).map_err(|_| KEY_ERROR)
}

/// A complete file that only this user can read, still under a temporary name.
fn private_file(directory: &Path, contents: &[u8]) -> StoreResult<tempfile::NamedTempFile> {
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|_| STORE_ERROR)?;
    file.write_all(contents).map_err(|_| STORE_ERROR)?;
    file.as_file().sync_all().map_err(|_| STORE_ERROR)?;
    Ok(file)
}

fn write_private_file(directory: &Path, name: &str, contents: &[u8]) -> StoreResult<()> {
    private_file(directory, contents)?
        .persist(directory.join(name))
        .map(drop)
        .map_err(|_| STORE_ERROR)
}

fn system_key(service: &str, can_create: bool) -> StoreResult<StoreKey> {
    let entry = keyring::Entry::new(service, KEY_ENTRY).map_err(|_| KEY_ERROR)?;
    let mut key = Zeroizing::new([0; 32]);
    match entry.get_secret() {
        Ok(secret) => {
            let secret = Zeroizing::new(secret);
            if secret.len() != key.len() {
                return Err(KEY_ERROR);
            }
            key.copy_from_slice(&secret);
        }
        Err(keyring::Error::NoEntry) if can_create => {
            OsRng.try_fill_bytes(&mut key[..]).map_err(|_| KEY_ERROR)?;
            entry.set_secret(&key[..]).map_err(|_| KEY_ERROR)?;
        }
        Err(keyring::Error::NoEntry) => return Err(KEY_MISSING_ERROR),
        Err(_) => return Err(KEY_ERROR),
    }
    Ok(key)
}

fn dev_key(directory: &Path, can_create: bool) -> StoreResult<StoreKey> {
    let path = directory.join(DEV_KEY_FILE);
    match fs::read(&path) {
        Ok(bytes) => {
            let bytes = Zeroizing::new(bytes);
            let mut key = Zeroizing::new([0; 32]);
            if bytes.len() != key.len() {
                return Err(STORE_ERROR);
            }
            key.copy_from_slice(&bytes);
            Ok(key)
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {
            if !can_create {
                return Err(DEV_KEY_MISSING_ERROR);
            }
            let mut key = Zeroizing::new([0; 32]);
            OsRng
                .try_fill_bytes(&mut key[..])
                .map_err(|_| STORE_ERROR)?;
            // The initialization lock serializes creation. Publish only a complete key file.
            private_file(directory, &key[..])?
                .persist_noclobber(path)
                .map_err(|_| STORE_ERROR)?;
            Ok(key)
        }
        Err(_) => Err(STORE_ERROR),
    }
}

#[tauri::command]
pub async fn read_meta(store: State<'_, WorkspaceStore>) -> Result<Option<Value>, OpenFailure> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = store.read_meta_relational(|can_create| store.storage_key(can_create));
        if matches!(result, Err(DECRYPTION_ERROR)) {
            store.forget_key()?;
        }
        if result.is_ok() {
            let _ = store.clean_attachments(|can_create| store.storage_key(can_create));
        }
        result
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(OpenFailure::from)
}

/// Sets aside local data that can no longer be opened, so the app can start empty.
#[tauri::command]
pub async fn reset_workspace(store: State<'_, WorkspaceStore>) -> Result<(), OpenFailure> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.forget_key()?;
        store.archive_unreadable(|can_create| store.storage_key(can_create))
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(OpenFailure::from)
}

#[tauri::command]
pub async fn write_space(
    store: State<'_, WorkspaceStore>,
    generation: Option<i64>,
    update: Value,
) -> Result<Value, String> {
    let store = store.inner().clone();
    let update: scoped::SpaceWrite = serde_json::from_value(update).map_err(|_| STORE_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || {
        store.write_space_relational(generation, update, |can_create| {
            store.storage_key(can_create)
        })
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

/// The local space's working layer, whichever space is open: bringing it into an account reads it from there.
#[tauri::command]
pub async fn read_local_layer(store: State<'_, WorkspaceStore>) -> Result<Option<Value>, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<Option<Value>> {
        let db = store.open_relational(|can_create| store.storage_key(can_create))?;
        scoped::read_local_layer(&db).map_err(|_| STORE_ERROR)
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn read_layer(
    store: State<'_, WorkspaceStore>,
    selection: Value,
    layer: Option<String>,
) -> Result<Option<Value>, String> {
    let store = store.inner().clone();
    let selection: scoped::Selection =
        serde_json::from_value(selection).map_err(|_| STORE_ERROR)?;
    let layer = layer.unwrap_or_else(|| "working".to_owned());
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<Option<Value>> {
        let db = store.open_relational(|can_create| store.storage_key(can_create))?;
        scoped::read_layer(&db, &selection, &layer).map_err(|_| STORE_ERROR)
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn read_workspace_context(
    store: State<'_, WorkspaceStore>,
    selection: Value,
    kind: String,
    id: String,
) -> Result<Option<Value>, String> {
    let store = store.inner().clone();
    let selection: scoped::Selection =
        serde_json::from_value(selection).map_err(|_| STORE_ERROR)?;
    let query = match kind.as_str() {
        "task" => include_str!("../../../../packages/core/sqlite/queries/task-context.sql"),
        "project" => {
            include_str!("../../../../packages/core/sqlite/queries/project-context.sql")
        }
        _ => return Err(STORE_ERROR.into()),
    };
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<Option<Value>> {
        let mut db = store.open_relational(|can_create| store.storage_key(can_create))?;
        let tx = db.transaction().map_err(|_| STORE_ERROR)?;
        if scoped::generation(&tx, &selection).map_err(|_| STORE_ERROR)?
            != Some(selection.generation)
        {
            return Err(SAVE_CONFLICT);
        }
        let json: Option<String> = tx
            .query_row(query, [&selection.space_id, "working", &id], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|_| STORE_ERROR)?;
        tx.commit().map_err(|_| STORE_ERROR)?;
        json.map(|json| serde_json::from_str(&json).map_err(|_| STORE_ERROR))
            .transpose()
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn read_scope(store: State<'_, WorkspaceStore>, request: Value) -> Result<Value, String> {
    let store = store.inner().clone();
    let request: scoped::ScopeRequest = serde_json::from_value(request).map_err(|_| STORE_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<Value> {
        let db = store.open_relational(|can_create| store.storage_key(can_create))?;
        scoped::read_scope(&db, request)
            .map_err(|_| STORE_ERROR)?
            .ok_or(SAVE_CONFLICT)
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn commit_changes(
    store: State<'_, WorkspaceStore>,
    commit: Value,
) -> Result<i64, String> {
    let store = store.inner().clone();
    let commit: scoped::ChangesCommit = serde_json::from_value(commit).map_err(|_| STORE_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<i64> {
        let mut db = store.open_relational(|can_create| store.storage_key(can_create))?;
        let (outcome, removed) =
            scoped::commit_changes(&mut db, commit).map_err(|_| STORE_ERROR)?;
        match outcome {
            scoped::CommitOutcome::Applied { generation } => {
                store.remove_attachment_files(&removed);
                Ok(generation)
            }
            _ => Err(SAVE_CONFLICT),
        }
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn reconcile_replica(
    store: State<'_, WorkspaceStore>,
    request: Value,
) -> Result<i64, String> {
    let store = store.inner().clone();
    let request: scoped::ReconcileRequest =
        serde_json::from_value(request).map_err(|_| STORE_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<i64> {
        let mut db = store.open_relational(|can_create| store.storage_key(can_create))?;
        let (outcome, removed) =
            scoped::reconcile_replica(&mut db, request).map_err(|_| STORE_ERROR)?;
        match outcome {
            scoped::CommitOutcome::Applied { generation } => {
                store.remove_attachment_files(&removed);
                Ok(generation)
            }
            _ => Err(SAVE_CONFLICT),
        }
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn apply_replay(store: State<'_, WorkspaceStore>, commit: Value) -> Result<i64, String> {
    let store = store.inner().clone();
    let commit: scoped::ReplayCommit = serde_json::from_value(commit).map_err(|_| STORE_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || -> StoreResult<i64> {
        let mut db = store.open_relational(|can_create| store.storage_key(can_create))?;
        let (outcome, removed) = scoped::apply_replay(&mut db, commit).map_err(|_| STORE_ERROR)?;
        match outcome {
            scoped::CommitOutcome::Applied { generation } => {
                store.remove_attachment_files(&removed);
                Ok(generation)
            }
            _ => Err(SAVE_CONFLICT),
        }
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[tauri::command]
pub async fn mark_operation_sent(
    store: State<'_, WorkspaceStore>,
    selection: scoped::Selection,
    id: String,
) -> Result<i64, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = store.open_relational(|can_create| store.storage_key(can_create))?;
        scoped::mark_sent(&mut db, &selection, &id)
            .map_err(|_| STORE_ERROR)?
            .ok_or(SAVE_CONFLICT)
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caches_the_system_key_after_the_first_load() {
        let store = WorkspaceStore::new(
            PathBuf::from("unused"),
            "app.feito.desktop.test.cache".into(),
        );
        *store.key_cache.lock().unwrap() = Some(Zeroizing::new([9; 32]));
        // Would fail against a real vault; the cached key is returned instead.
        assert_eq!(&store.storage_key(false).unwrap()[..], &[9; 32]);
        assert_eq!(&store.clone().storage_key(false).unwrap()[..], &[9; 32]);
    }
}
