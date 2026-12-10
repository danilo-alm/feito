//! Atualização do app pelo manifesto `latest.json` publicado nas releases do GitHub.
//!
//! O plugin confere a assinatura do pacote com a chave pública de `tauri.conf.json` antes de instalar.
//! A interface decide quando oferecer a atualização, porque um espaço sincronizado depende da
//! versão do servidor.

use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

/// A última atualização encontrada, instalada só se a interface pedir a mesma versão que mostrou.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[tauri::command]
pub async fn check_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<String>, String> {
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
    let available = update.as_ref().map(|update| update.version.clone());
    *pending.0.lock().await = update;
    Ok(available)
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    version: String,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .await
        .clone()
        .filter(|update| update.version == version)
        .ok_or("A atualização não está mais disponível. Verifique de novo.")?;
    // No Windows, o instalador assume daqui e fecha o app.
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| error.to_string())?;
    app.restart()
}
