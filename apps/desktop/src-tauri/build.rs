fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "read_meta",
            "write_space",
            "read_layer",
            "reset_workspace",
            "has_recovery_key",
            "create_recovery_key",
            "open_with_recovery_key",
            "read_workspace_context",
            "read_scope",
            "commit_changes",
            "reconcile_replica",
            "apply_replay",
            "mark_operation_sent",
            "list_local_attachments",
            "save_local_attachment",
            "read_local_attachment",
            "delete_local_attachment",
            "set_local_thumbnail",
            "attachment_copies",
            "save_attachment_copy",
            "read_attachment_copy",
            "server_request",
            "upload_attachment",
            "read_attachment",
            "start_product_events",
            "stop_product_events",
            "open_public_project",
            "save_download",
            "save_local_backup",
            "start_mcp",
            "stop_mcp",
            "answer_mcp",
            "mcp_command",
            "mcp_clients",
            "set_mcp_client",
        ]),
    ))
    .expect("Falha ao configurar o aplicativo Tauri");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        // Tauri embeds its manifest in the app binary. Integration tests that use the
        // mock window also need Common Controls v6 when Windows loads the executable.
        let manifest =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/windows-app.manifest");
        println!("cargo:rerun-if-changed={}", manifest.display());
        println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
            manifest.display()
        );
    }
}
