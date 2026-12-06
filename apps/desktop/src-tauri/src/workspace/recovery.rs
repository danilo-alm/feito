//! Optional recovery code: opens the local data when the system vault loses its key.
//!
//! The file beside the database keeps the data key sealed by the code. The code itself is shown
//! once and never stored. It has 140 random bits, so it needs no slow key derivation.

use hkdf::Hkdf;
use sha2::Sha256;

use super::{attachments::blocking, *};

pub(super) const FILE: &str = "recovery.key";
const CODE_LENGTH: usize = 28;
// Crockford base32: no I, L, O or U, which are easy to confuse when copied by hand.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const KEY_ID_BYTES: usize = 16;

fn derive(input: &[u8], purpose: &[u8], output: &mut [u8]) -> StoreResult<()> {
    Hkdf::<Sha256>::new(None, input)
        .expand(purpose, output)
        .map_err(|_| KEY_ERROR)
}

/// Tells which data key a file belongs to, without revealing the key.
fn key_id(root: &StoreKey) -> StoreResult<[u8; KEY_ID_BYTES]> {
    let mut id = [0; KEY_ID_BYTES];
    derive(&root[..], b"Feito/recovery/key-id/v1", &mut id)?;
    Ok(id)
}

fn new_code() -> StoreResult<Zeroizing<String>> {
    let mut random = Zeroizing::new([0; CODE_LENGTH]);
    OsRng
        .try_fill_bytes(&mut random[..])
        .map_err(|_| STORE_ERROR)?;
    Ok(Zeroizing::new(
        random
            .iter()
            .map(|byte| char::from(ALPHABET[usize::from(byte & 31)]))
            .collect(),
    ))
}

fn code_key(code: &str) -> StoreResult<StoreKey> {
    let mut normalized = Zeroizing::new(String::with_capacity(code.len()));
    for character in code.chars().filter(|c| !c.is_whitespace() && *c != '-') {
        normalized.push(match character.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            other => other,
        });
    }
    if normalized.len() != CODE_LENGTH {
        return Err(WRONG_CODE_ERROR);
    }
    let mut key = Zeroizing::new([0; 32]);
    derive(
        normalized.as_bytes(),
        b"Feito/recovery/wrap/v1",
        &mut key[..],
    )?;
    Ok(key)
}

fn unwrap_key(code: &str, file: &[u8]) -> StoreResult<StoreKey> {
    let (id, sealed) = file.split_at_checked(KEY_ID_BYTES).ok_or(DAMAGED_ERROR)?;
    let opened = open_sealed(&code_key(code)?, id, sealed).map_err(|_| WRONG_CODE_ERROR)?;
    let mut key = Zeroizing::new([0; 32]);
    if opened.len() != key.len() {
        return Err(DAMAGED_ERROR);
    }
    key.copy_from_slice(&opened);
    Ok(key)
}

impl WorkspaceStore {
    fn has_recovery_key(&self) -> StoreResult<bool> {
        let file = match fs::read(self.directory.join(FILE)) {
            Ok(file) => file,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
            Err(_) => return Err(STORE_ERROR),
        };
        // With the data open, a file left by an earlier data key does not count.
        match self.key_cache.lock().map_err(|_| KEY_ERROR)?.as_ref() {
            Some(key) => Ok(file.starts_with(&key_id(key)?)),
            None => Ok(true),
        }
    }

    /// Replaces any earlier code. The data is not encrypted again.
    fn create_recovery_key(
        &self,
        load_key: impl FnOnce(bool) -> StoreResult<StoreKey>,
    ) -> StoreResult<Zeroizing<String>> {
        let _initialization = self.lock_initialization()?;
        let mut root = None;
        // Only a key that opens the data is worth keeping.
        self.open_locked(|can_create| {
            let key = load_key(can_create)?;
            root = Some(key.clone());
            Ok(key)
        })?;
        let root = root.ok_or(KEY_ERROR)?;
        let code = new_code()?;
        let mut file = key_id(&root)?.to_vec();
        let sealed = seal(&code_key(&code)?, &file, &root[..])?;
        file.extend(sealed);
        write_private_file(&self.directory, FILE, &file)?;
        Ok(code)
    }

    /// Puts the key back only after it opens the data. A failure changes nothing.
    fn open_with_recovery_key(
        &self,
        code: &str,
        save_key: impl FnOnce(&StoreKey) -> StoreResult<()>,
    ) -> StoreResult<()> {
        let _initialization = self.lock_initialization()?;
        let file = fs::read(self.directory.join(FILE)).map_err(|_| STORE_ERROR)?;
        let key = unwrap_key(code, &file)?;
        self.open_locked(|can_create| {
            if can_create {
                return Err(STORE_ERROR);
            }
            Ok(key.clone())
        })
        .map_err(|error| match error {
            DECRYPTION_ERROR => DAMAGED_ERROR,
            other => other,
        })?;
        save_key(&key)?;
        *self.key_cache.lock().map_err(|_| KEY_ERROR)? = Some(key);
        Ok(())
    }

    fn replace_storage_key(&self, key: &StoreKey) -> StoreResult<()> {
        match self.credential_service() {
            Some(service) => keyring::Entry::new(service, KEY_ENTRY)
                .and_then(|entry| entry.set_secret(&key[..]))
                .map_err(|_| KEY_ERROR),
            None => write_private_file(&self.directory, DEV_KEY_FILE, &key[..]),
        }
    }
}

#[tauri::command]
pub async fn has_recovery_key(store: State<'_, WorkspaceStore>) -> Result<bool, String> {
    blocking(&store, WorkspaceStore::has_recovery_key).await
}

#[tauri::command]
pub async fn create_recovery_key(store: State<'_, WorkspaceStore>) -> Result<String, String> {
    blocking(&store, |store| {
        store
            .create_recovery_key(|can_create| store.storage_key(can_create))
            .map(|code| code.to_string())
    })
    .await
}

#[tauri::command]
pub async fn open_with_recovery_key(
    store: State<'_, WorkspaceStore>,
    code: String,
) -> Result<(), OpenFailure> {
    let store = store.inner().clone();
    let code = Zeroizing::new(code);
    tauri::async_runtime::spawn_blocking(move || {
        store.open_with_recovery_key(&code, |key| store.replace_storage_key(key))
    })
    .await
    .map_err(|_| STORE_ERROR)?
    .map_err(OpenFailure::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const DATABASE: &str = "feito-relational.sqlite3";

    fn document() -> Value {
        json!({ "version": 1, "active": "local", "local": {
            "preferences": { "timezone": "UTC", "theme": "system" },
            "projects": [{
                "id": "inbox", "revision": 1, "isInbox": true,
                "data": { "name": "Inbox", "archived": false, "view": { "layout": "list", "sortMode": "manual", "showCompleted": false } }
            }],
            "sections": [], "labels": [], "taskLabels": [], "occurrences": [], "tasks": [],
        } })
    }

    /// The development store keeps its key in a file, which stands in for the vault here.
    fn reopen(directory: &Path) -> WorkspaceStore {
        WorkspaceStore::new_dev(directory.into())
    }

    fn create(store: &WorkspaceStore) -> Zeroizing<String> {
        store
            .create_recovery_key(|can_create| store.storage_key(can_create))
            .unwrap()
    }

    fn unlock(store: &WorkspaceStore, code: &str) -> StoreResult<()> {
        store.open_with_recovery_key(code, |key| store.replace_storage_key(key))
    }

    fn read(store: &WorkspaceStore) -> StoreResult<Option<Value>> {
        store.read_meta_relational(|can_create| store.storage_key(can_create))
    }

    fn with_code() -> (tempfile::TempDir, Zeroizing<String>) {
        let directory = tempfile::tempdir().unwrap();
        let store = reopen(directory.path());
        let workspace = document()["local"].take();
        store
            .write_space_relational(
                None,
                scoped::SpaceWrite::Init {
                    local_id: Some("inbox".into()),
                    snapshot: Some(scoped::snapshot_for_workspace(workspace)),
                },
                |can_create| store.storage_key(can_create),
            )
            .unwrap();
        assert!(!store.has_recovery_key().unwrap());
        let code = create(&store);
        assert!(store.has_recovery_key().unwrap());
        (directory, code)
    }

    #[test]
    fn opens_the_data_and_restores_a_missing_key() {
        let (directory, code) = with_code();
        assert_eq!(code.len(), CODE_LENGTH);
        let file = fs::read(directory.path().join(FILE)).unwrap();
        assert!(!file.windows(8).any(|bytes| bytes == &code.as_bytes()[..8]));
        let key = directory.path().join(DEV_KEY_FILE);
        let original = fs::read(&key).unwrap();
        assert!(!file.windows(8).any(|bytes| bytes == &original[..8]));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(directory.path().join(FILE)).unwrap();
            assert_eq!(mode.permissions().mode() & 0o777, 0o600);
        }

        fs::remove_file(&key).unwrap();
        let store = reopen(directory.path());
        assert_eq!(read(&store).err(), Some(DEV_KEY_MISSING_ERROR));
        assert!(store.has_recovery_key().unwrap());
        // Typed by hand: groups, lower case and look-alike letters.
        let typed = code
            .to_lowercase()
            .replace('0', "o")
            .replace('1', "l")
            .as_bytes()
            .chunks(4)
            .map(|group| std::str::from_utf8(group).unwrap())
            .collect::<Vec<_>>()
            .join(" ");
        unlock(&store, &typed).unwrap();

        assert_eq!(fs::read(&key).unwrap(), original);
        assert!(read(&store).unwrap().is_some());
        assert!(read(&reopen(directory.path())).unwrap().is_some());
    }

    #[test]
    fn replaces_a_vault_key_that_does_not_open_the_data() {
        let (directory, code) = with_code();
        fs::write(directory.path().join(DEV_KEY_FILE), [8; 32]).unwrap();
        let store = reopen(directory.path());
        assert_eq!(read(&store).err(), Some(DECRYPTION_ERROR));
        unlock(&store, &code).unwrap();
        assert!(read(&reopen(directory.path())).unwrap().is_some());
    }

    #[test]
    fn a_wrong_or_replaced_code_changes_nothing() {
        let (directory, old) = with_code();
        let code = create(&reopen(directory.path()));
        assert_ne!(*old, *code);
        let key = directory.path().join(DEV_KEY_FILE);
        fs::remove_file(&key).unwrap();
        let database = fs::read(directory.path().join(DATABASE)).unwrap();
        let file = fs::read(directory.path().join(FILE)).unwrap();
        let store = reopen(directory.path());

        for wrong in [old.as_str(), &"0".repeat(CODE_LENGTH), "ABCD", "", "ééé"] {
            assert_eq!(unlock(&store, wrong).err(), Some(WRONG_CODE_ERROR));
        }

        assert!(!key.exists());
        assert!(store.key_cache.lock().unwrap().is_none());
        assert_eq!(fs::read(directory.path().join(DATABASE)).unwrap(), database);
        assert_eq!(fs::read(directory.path().join(FILE)).unwrap(), file);
        unlock(&store, &code).unwrap();
        assert!(read(&store).unwrap().is_some());
    }

    #[test]
    fn keeps_the_vault_untouched_when_the_data_is_damaged_or_the_vault_refuses() {
        let (directory, code) = with_code();
        fs::remove_file(directory.path().join(DEV_KEY_FILE)).unwrap();
        let store = reopen(directory.path());
        assert_eq!(
            store.open_with_recovery_key(&code, |_| Err(KEY_ERROR)),
            Err(KEY_ERROR)
        );
        assert!(store.key_cache.lock().unwrap().is_none());

        fs::write(directory.path().join(DATABASE), [1; 8192]).unwrap();
        assert_eq!(
            store.open_with_recovery_key(&code, |_| panic!("must not save the key")),
            Err(DAMAGED_ERROR)
        );
    }

    #[test]
    fn opens_a_folder_copied_to_another_computer() {
        let (directory, code) = with_code();
        let other = tempfile::tempdir().unwrap();
        for name in [DATABASE, FILE] {
            fs::copy(directory.path().join(name), other.path().join(name)).unwrap();
        }
        let store = reopen(other.path());
        unlock(&store, &code).unwrap();
        assert!(read(&store).unwrap().is_some());
    }

    #[test]
    fn starting_empty_keeps_the_code_with_the_old_files() {
        let (directory, code) = with_code();
        fs::remove_file(directory.path().join(DEV_KEY_FILE)).unwrap();
        let store = reopen(directory.path());
        store
            .archive_unreadable(|can_create| store.storage_key(can_create))
            .unwrap();
        assert!(read(&store).unwrap().is_none());
        assert!(!store.has_recovery_key().unwrap());

        let archive = fs::read_dir(directory.path().join("recovery"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let old = reopen(&archive);
        unlock(&old, &code).unwrap();
        assert!(read(&old).unwrap().is_some());
    }

    #[test]
    fn ignores_a_file_from_an_earlier_data_key() {
        let (directory, _) = with_code();
        fs::remove_file(directory.path().join(DATABASE)).unwrap();
        fs::remove_file(directory.path().join(DEV_KEY_FILE)).unwrap();
        let store = reopen(directory.path());
        assert!(read(&store).unwrap().is_none());
        assert!(!store.has_recovery_key().unwrap());
        create(&store);
        assert!(store.has_recovery_key().unwrap());
    }
}
