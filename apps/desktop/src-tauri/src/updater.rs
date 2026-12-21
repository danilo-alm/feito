//! Atualização do app pelo manifesto `latest.json` publicado nas releases do GitHub.
//!
//! O plugin confere a assinatura do pacote com a chave pública de `tauri.conf.json` antes de instalar.
//! A interface decide quando oferecer a atualização, porque um espaço sincronizado depende da
//! versão do servidor, e quando instalar o pacote já baixado, porque a instalação reinicia o app.

use std::{
    sync::{Mutex as StdMutex, PoisonError},
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::{sync::Mutex, task::AbortHandle};

const UNAVAILABLE: &str = "A atualização não está mais disponível. Verifique de novo.";

#[derive(Default)]
pub struct PendingUpdate {
    /// A última atualização encontrada, baixada só se a interface pedir a mesma versão que mostrou.
    found: Mutex<Option<Update>>,
    /// O pacote já baixado e conferido, à espera da instalação.
    package: Mutex<Option<(Update, Vec<u8>)>>,
    download: StdMutex<Option<AbortHandle>>,
}

impl PendingUpdate {
    /// Interrompe o download em andamento, se houver, e guarda o próximo.
    fn replace_download(&self, next: Option<AbortHandle>) {
        let mut download = self.download.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(previous) = std::mem::replace(&mut *download, next) {
            previous.abort();
        }
    }
}

#[derive(Serialize)]
pub struct AvailableUpdate {
    version: String,
    /// O protocolo de sincronização da versão nova: o servidor precisa conhecê-lo antes do app.
    protocol: Option<u64>,
}

/// O manifesto traz o protocolo num campo próprio do Feito, que o plugin ignora.
fn sync_protocol(manifest: &serde_json::Value) -> Option<u64> {
    manifest.get("protocol")?.as_u64()
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DownloadProgress {
    received: u64,
    /// O servidor pode não informar o tamanho do pacote.
    total: Option<u64>,
}

/// Soma os blocos recebidos e avisa a interface no máximo dez vezes por segundo.
#[derive(Default)]
struct ProgressMeter {
    received: u64,
    reported: Option<Instant>,
}

impl ProgressMeter {
    fn add(&mut self, bytes: usize, total: Option<u64>, now: Instant) -> Option<DownloadProgress> {
        self.received += bytes as u64;
        let finished = total.is_some_and(|total| self.received >= total);
        let waiting = self
            .reported
            .is_some_and(|last| now.duration_since(last) < Duration::from_millis(100));
        if waiting && !finished {
            return None;
        }
        self.reported = Some(now);
        Some(DownloadProgress {
            received: self.received,
            total,
        })
    }
}

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<AvailableUpdate>, String> {
    // O build de desenvolvimento não se compara às releases.
    if cfg!(dev) {
        return Ok(None);
    }
    let update = app
        .updater()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;
    let available = update.as_ref().map(|update| AvailableUpdate {
        version: update.version.clone(),
        protocol: sync_protocol(&update.raw_json),
    });
    *pending.found.lock().await = update;
    Ok(available)
}

/// Baixa o pacote e confere a assinatura, sem instalar.
#[tauri::command]
pub async fn download_app_update(
    pending: State<'_, PendingUpdate>,
    version: String,
    on_progress: Channel<DownloadProgress>,
) -> Result<(), String> {
    let update = pending
        .found
        .lock()
        .await
        .clone()
        .filter(|update| update.version == version)
        .ok_or(UNAVAILABLE)?;
    *pending.package.lock().await = None;
    let source = update.clone();
    let task = tokio::spawn(async move {
        let mut meter = ProgressMeter::default();
        source
            .download(
                |bytes, total| {
                    if let Some(progress) = meter.add(bytes, total, Instant::now()) {
                        let _ = on_progress.send(progress);
                    }
                },
                || {},
            )
            .await
    });
    pending.replace_download(Some(task.abort_handle()));
    let bytes = task
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    *pending.package.lock().await = Some((update, bytes));
    Ok(())
}

#[tauri::command]
pub async fn cancel_app_update(pending: State<'_, PendingUpdate>) -> Result<(), String> {
    pending.replace_download(None);
    *pending.package.lock().await = None;
    Ok(())
}

/// Instala o pacote já baixado e reinicia o app. O pacote continua guardado se a instalação falhar.
#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    version: String,
) -> Result<(), String> {
    let package = pending.package.lock().await;
    let (update, bytes) = package
        .as_ref()
        .filter(|(update, _)| update.version == version)
        .ok_or(UNAVAILABLE)?;
    // No Windows, o instalador assume daqui e fecha o app.
    update.install(bytes).map_err(|error| error.to_string())?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_manifest_may_carry_the_sync_protocol() {
        let manifest = serde_json::json!({ "version": "1.2.0", "protocol": 2 });
        assert_eq!(sync_protocol(&manifest), Some(2));
        assert_eq!(
            sync_protocol(&serde_json::json!({ "version": "1.2.0" })),
            None
        );
    }

    #[test]
    fn progress_is_throttled_but_always_reports_the_end() {
        let start = Instant::now();
        let at = |millis| start + Duration::from_millis(millis);
        let mut meter = ProgressMeter::default();
        let progress = |received| {
            Some(DownloadProgress {
                received,
                total: Some(100),
            })
        };
        assert_eq!(meter.add(10, Some(100), at(0)), progress(10));
        assert_eq!(meter.add(10, Some(100), at(50)), None);
        assert_eq!(meter.add(10, Some(100), at(100)), progress(30));
        assert_eq!(meter.add(70, Some(100), at(110)), progress(100));
    }

    #[test]
    fn progress_works_without_a_known_size() {
        let mut meter = ProgressMeter::default();
        let sent = meter.add(10, None, Instant::now());
        assert_eq!(
            sent,
            Some(DownloadProgress {
                received: 10,
                total: None
            })
        );
    }

    #[test]
    fn a_new_download_or_a_cancel_interrupts_the_previous_one() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        runtime.block_on(async {
            let pending = PendingUpdate::default();
            let first = tokio::spawn(std::future::pending::<()>());
            pending.replace_download(Some(first.abort_handle()));
            let second = tokio::spawn(std::future::pending::<()>());
            pending.replace_download(Some(second.abort_handle()));
            assert!(first.await.unwrap_err().is_cancelled());
            assert!(!second.is_finished());
            pending.replace_download(None);
            assert!(second.await.unwrap_err().is_cancelled());
        });
    }
}
