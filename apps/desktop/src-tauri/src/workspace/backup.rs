//! Backup of the local workspace. Without attachments it is the same readable JSON as always. With
//! them, a ZIP has that JSON, the files and an index that links each file to its task.
use std::{collections::HashMap, io::BufWriter};

use serde_json::json;
use tauri::{AppHandle, Manager};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use super::*;
use crate::download::{self, DOWNLOAD_ERROR};

/// The file is open by whoever has it, like the JSON.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRequest {
    space_id: String,
    /// Without an extension.
    name: String,
    document: String,
    /// The reference that the document uses for each task.
    tasks: HashMap<String, String>,
}

impl WorkspaceStore {
    fn save_backup(
        &self,
        directory: &Path,
        backup: &BackupRequest,
        load_key: impl Fn(bool) -> StoreResult<StoreKey>,
    ) -> Result<String, String> {
        let failed = |_| DOWNLOAD_ERROR.to_owned();
        let mut attachments = self.list_attachments(&backup.space_id, None, &load_key)?;
        // The document was written first and may not have the newest task.
        attachments.retain(|attachment| backup.tasks.contains_key(&attachment.task_id));
        if attachments.is_empty() {
            return download::save(directory, &format!("{}.json", backup.name), |file| {
                file.write_all(backup.document.as_bytes())
                    .map_err(|_| DOWNLOAD_ERROR.to_owned())
            });
        }
        download::save(directory, &format!("{}.zip", backup.name), |file| {
            // Photos, audio and PDFs are already compressed.
            let options = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Stored)
                .unix_permissions(0o600);
            let mut zip = ZipWriter::new(BufWriter::new(file));
            zip.start_file("dados.json", options)
                .map_err(|_| DOWNLOAD_ERROR)?;
            zip.write_all(backup.document.as_bytes()).map_err(failed)?;
            let mut index = Vec::new();
            for attachment in &attachments {
                let contents = self
                    .open_attachment(&backup.space_id, &attachment.id, &load_key)
                    .map_err(|_| {
                        format!(
                            "Não foi possível ler o anexo “{}”. O backup não foi salvo.",
                            attachment.name
                        )
                    })?;
                // Deleted while the backup was being written.
                let Some(contents) = contents else { continue };
                let path = format!(
                    "anexos/{:04}-{}",
                    index.len() + 1,
                    download::file_name(&attachment.name)
                );
                zip.start_file(&path, options).map_err(|_| DOWNLOAD_ERROR)?;
                zip.write_all(&contents).map_err(failed)?;
                index.push(json!({
                    "path": path, "taskId": backup.tasks[&attachment.task_id],
                    "name": attachment.name, "contentType": attachment.content_type,
                    "size": attachment.size, "durationMs": attachment.duration_ms,
                    "createdAt": attachment.created_at,
                }));
            }
            zip.start_file("anexos.json", options)
                .map_err(|_| DOWNLOAD_ERROR)?;
            let index = json!({
                "type": "feito-attachments", "schemaVersion": 1, "attachments": index,
            });
            zip.write_all(index.to_string().as_bytes())
                .map_err(failed)?;
            zip.finish()
                .map_err(|_| DOWNLOAD_ERROR)?
                .flush()
                .map_err(failed)
        })
    }
}

/// Saves the backup in Downloads and answers with the name used.
#[tauri::command]
pub async fn save_local_backup(
    app: AppHandle,
    store: State<'_, WorkspaceStore>,
    backup: BackupRequest,
) -> Result<String, String> {
    let directory = app.path().download_dir().map_err(|_| DOWNLOAD_ERROR)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&directory).map_err(|_| DOWNLOAD_ERROR)?;
        store.save_backup(&directory, &backup, |can_create| {
            store.storage_key(can_create)
        })
    })
    .await
    .map_err(|_| DOWNLOAD_ERROR)?
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    use zip::ZipArchive;

    use super::super::attachments::tests::{key, save, store_with, FIRST, SECOND};
    use super::*;

    fn request() -> BackupRequest {
        BackupRequest {
            space_id: "inbox".into(),
            name: "feito-dados-2026-01-01".into(),
            document: "{\"type\":\"feito-data\"}".into(),
            tasks: HashMap::from([("task".into(), "t1".into())]),
        }
    }

    #[test]
    fn writes_the_document_alone_or_with_the_files_of_its_tasks() {
        let (_directory, store) = store_with(&["task", "nova"]);
        let downloads = tempfile::tempdir().unwrap();
        save(&store, SECOND, "nova", b"fora do documento");
        let name = store.save_backup(downloads.path(), &request(), key);
        assert_eq!(name.as_deref(), Ok("feito-dados-2026-01-01.json"));

        save(&store, FIRST, "task", b"conteudo");
        let name = store
            .save_backup(downloads.path(), &request(), key)
            .unwrap();
        assert_eq!(name, "feito-dados-2026-01-01.zip");
        let file = fs::File::open(downloads.path().join(name)).unwrap();
        let mut zip = ZipArchive::new(file).unwrap();
        let mut text = |path: &str| {
            let mut text = String::new();
            zip.by_name(path)
                .unwrap()
                .read_to_string(&mut text)
                .unwrap();
            text
        };
        assert_eq!(text("dados.json"), request().document);
        assert_eq!(text("anexos/0001-Contrato privado.pdf"), "conteudo");
        let index: Value = serde_json::from_str(&text("anexos.json")).unwrap();
        assert_eq!(index["attachments"].as_array().unwrap().len(), 1);
        assert_eq!(index["attachments"][0]["taskId"], "t1");
    }

    #[test]
    fn does_not_save_a_backup_without_one_of_its_files() {
        let (_directory, store) = store_with(&["task"]);
        let downloads = tempfile::tempdir().unwrap();
        save(&store, FIRST, "task", b"conteudo");
        fs::write(store.attachment_path("inbox", FIRST), b"corrompido").unwrap();
        let error = store
            .save_backup(downloads.path(), &request(), key)
            .unwrap_err();
        assert!(error.contains("Contrato privado.pdf"), "{error}");
        assert_eq!(fs::read_dir(downloads.path()).unwrap().count(), 0);
    }
}
