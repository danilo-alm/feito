#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "linux")]
mod button_layout;
mod download;
mod drag_out;
mod focus_tray;
#[cfg(target_os = "macos")]
mod history_swipe;
mod mcp;
mod mcp_clients;
mod server;
mod updater;
mod workspace;

use tauri::{
    webview::{NewWindowResponse, PermissionKind, PermissionResponse},
    Manager, WebviewWindowBuilder,
};

fn main() {
    let context = tauri::generate_context!();
    let mut arguments = std::env::args().skip(1);
    if arguments.next().as_deref() == Some("--mcp") {
        mcp::run_stdio(
            &mcp::identifier(&context.config().identifier),
            arguments.next(),
        );
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let directory = app.path().app_local_data_dir()?;
            let service = app.config().identifier.clone();
            let store = if cfg!(dev) {
                // The raw `tauri dev` command can also run without the dev config overlay.
                let directory = if service == "app.feito.desktop" {
                    directory.with_file_name("app.feito.desktop.dev")
                } else {
                    directory
                };
                workspace::WorkspaceStore::new_dev(directory)
            } else {
                workspace::WorkspaceStore::new(directory, service)
            };
            app.manage(store.clone());
            app.manage(mcp::McpServer::default());
            app.manage(updater::PendingUpdate::default());
            app.manage(server::ServerSessions::new(store));
            focus_tray::setup(app.handle());
            drag_out::clear(app.handle());

            let window = &app.config().app.windows[0];
            let builder = WebviewWindowBuilder::from_config(app, window)?
                .on_navigation(|url| {
                    matches!(
                        (url.scheme(), url.host_str(), url.port()),
                        ("tauri", Some("localhost"), None)
                            | ("http", Some("tauri.localhost"), None)
                    ) || (cfg!(dev)
                        && url.scheme() == "http"
                        && url.host_str() == Some("127.0.0.1")
                        && url.port() == Some(1420))
                })
                .on_new_window(|_, _| NewWindowResponse::Deny)
                // The system still asks before the first recording.
                .on_permission_request(|_, kind| match kind {
                    PermissionKind::Microphone => PermissionResponse::Allow,
                    _ => PermissionResponse::Default,
                });
            #[cfg(target_os = "macos")]
            let history_swipe_enabled =
                objc2_app_kit::NSEvent::isSwipeTrackingFromScrollEventsEnabled();
            #[cfg(target_os = "macos")]
            let builder = if history_swipe_enabled {
                builder.initialization_script("window.__FEITO_HISTORY_SWIPE__ = true;")
            } else {
                builder
            };
            #[cfg(target_os = "linux")]
            let builder = builder.initialization_script(button_layout::initialization_script());
            let _window = builder.build()?;
            #[cfg(target_os = "linux")]
            button_layout::watch(&_window);
            #[cfg(target_os = "macos")]
            if history_swipe_enabled {
                history_swipe::listen(&_window)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            workspace::read_meta,
            workspace::write_space,
            workspace::read_layer,
            workspace::read_local_layer,
            workspace::reset_workspace,
            workspace::recovery::has_recovery_key,
            workspace::recovery::create_recovery_key,
            workspace::recovery::open_with_recovery_key,
            workspace::read_workspace_context,
            workspace::read_scope,
            workspace::commit_changes,
            workspace::reconcile_replica,
            workspace::apply_replay,
            workspace::mark_operation_sent,
            workspace::attachments::list_local_attachments,
            workspace::attachments::save_local_attachment,
            workspace::attachments::read_local_attachment,
            workspace::attachments::delete_local_attachment,
            workspace::attachments::set_local_thumbnail,
            workspace::backup::save_local_backup,
            workspace::copies::attachment_copies,
            workspace::copies::save_attachment_copy,
            workspace::copies::read_attachment_copy,
            workspace::drafts::task_drafts,
            download::save_download,
            drag_out::drag_attachment,
            mcp::start_mcp,
            mcp::stop_mcp,
            mcp::answer_mcp,
            mcp::mcp_command,
            mcp_clients::mcp_clients,
            mcp_clients::set_mcp_client,
            server::start_product_events,
            server::stop_product_events,
            server::open_public_project,
            server::open_support_page,
            server::open_password_page,
            server::open_feito_page,
            focus_tray::update_focus_tray,
            server::server_request,
            server::upload_attachment,
            server::read_attachment,
            updater::check_app_update,
            updater::download_app_update,
            updater::cancel_app_update,
            updater::install_app_update
        ])
        .run(context)
        .expect("Falha ao iniciar o Feito");
}
