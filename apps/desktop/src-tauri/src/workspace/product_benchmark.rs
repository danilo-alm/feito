use super::*;
use serde_json::json;
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
    time::Instant,
};
use tauri::{ipc::InvokeResponseBody, test, webview::InvokeRequest};

#[test]
#[ignore = "runs 50 repetitions for 8 commands in each synthetic workspace"]
fn measures_product_writes_over_native_ipc() {
    let size_filter = std::env::var("FEITO_BENCH_SIZE").ok();
    let space_filter = std::env::var("FEITO_BENCH_SPACE").ok();
    assert!(matches!(
        size_filter.as_deref(),
        None | Some("10000" | "100000")
    ));
    assert!(matches!(
        space_filter.as_deref(),
        None | Some("local" | "queued")
    ));
    for size in [10_000, 100_000] {
        for mode in ["local", "queued"] {
            if size_filter
                .as_ref()
                .is_none_or(|value| *value == size.to_string())
                && space_filter.as_deref().is_none_or(|value| value == mode)
            {
                measure(size, mode);
            }
        }
    }
}

fn measure(size: u64, mode: &str) {
    let directory = tempfile::tempdir().unwrap();
    let store = WorkspaceStore::new_dev(directory.path().to_path_buf());
    let app = test::mock_builder()
        .manage(store.clone())
        .invoke_handler(tauri::generate_handler![read_scope, commit_changes])
        .build(test::mock_context(test::noop_assets()))
        .unwrap();
    let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    let url = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };
    let web = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../web");
    let mut child = Command::new("node")
        .current_dir(web)
        .args([
            "--import=tsx",
            "tests/sqlite-proof/product-benchmark-desktop.ts",
        ])
        .arg(size.to_string())
        .arg(mode)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut reply = child.stdin.take().unwrap();
    let output = BufReader::new(child.stdout.take().unwrap());
    let mut verified = true;
    let mut scenarios = 0;

    #[derive(serde::Deserialize)]
    struct Message {
        command: String,
        body: Value,
    }

    for line in output.lines() {
        let Message { command, mut body } = serde_json::from_str(&line.unwrap()).unwrap();
        if command == "seed" {
            assert!(
                verified,
                "The previous scenario must be verified before reseeding"
            );
            verified = false;
            scenarios += 1;
            let mut db = store
                .open_relational(|create| store.storage_key(create))
                .unwrap();
            let tx = db.transaction().unwrap();
            tx.execute_batch("DELETE FROM selection; DELETE FROM spaces;")
                .unwrap();
            tx.commit().unwrap();
            let workspace = body["workspace"].take();
            let snap = scoped::snapshot_for_workspace(workspace);
            let space_id = body["spaceId"].as_str().unwrap().to_owned();
            if mode == "queued" {
                scoped::write_space(
                    &mut db,
                    None,
                    scoped::SpaceWrite::Init {
                        local_id: None,
                        snapshot: None,
                    },
                )
                .unwrap();
                scoped::write_space(
                    &mut db,
                    Some(1),
                    scoped::SpaceWrite::ConnectServer {
                        id: space_id,
                        origin: body["origin"].as_str().unwrap().to_owned(),
                        user_id: body["userId"].as_str().unwrap().to_owned(),
                        email: body["email"].as_str().unwrap().to_owned(),
                        cursor: 1,
                        snapshot: Some(snap),
                        remove_origin: None,
                    },
                )
                .unwrap();
            } else {
                scoped::write_space(
                    &mut db,
                    None,
                    scoped::SpaceWrite::Init {
                        local_id: Some(space_id),
                        snapshot: Some(snap),
                    },
                )
                .unwrap();
            }
            let expected_rows = if mode == "queued" { 2 * size } else { size };
            assert_eq!(count(&db, "SELECT count(*) FROM tasks"), expected_rows);
            assert_eq!(
                count(&db, "SELECT count(*) FROM projects"),
                expected_rows / size * 100
            );
            let gen = count(&db, "SELECT generation FROM selection");
            writeln!(reply, "[null,{}]", json!({ "generation": gen })).unwrap();
        } else if command == "verify" {
            let db = store
                .open_relational(|create| store.storage_key(create))
                .unwrap();
            let accepted = body["accepted"].as_u64().unwrap();
            let base_gen = if mode == "queued" { 2 } else { 1 };
            assert_eq!(
                count(&db, "SELECT generation FROM selection"),
                accepted + base_gen
            );
            assert_eq!(
                count(&db, "SELECT count(*) FROM pending_operations"),
                if mode == "queued" { accepted } else { 0 },
            );
            assert_eq!(
                count(&db, "SELECT count(*) FROM tasks WHERE layer = 'working'"),
                size + body["created"].as_u64().unwrap() - body["deleted"].as_u64().unwrap(),
            );
            verified = true;
            writeln!(reply, "[null,null]").unwrap();
        } else {
            let request_bytes = body.to_string().len();
            let start = Instant::now();
            let response = test::get_ipc_response(
                &window,
                InvokeRequest {
                    cmd: command.clone(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: url.parse().unwrap(),
                    body: tauri::ipc::InvokeBody::Json(body),
                    headers: Default::default(),
                    invoke_key: test::INVOKE_KEY.to_string(),
                },
            );
            let ms = start.elapsed().as_secs_f64() * 1000.0;
            let (json_reply, limit) = match response {
                Ok(InvokeResponseBody::Json(data)) => (data, false),
                Ok(InvokeResponseBody::Raw(_)) => panic!("Unexpected binary reply"),
                Err(error) => {
                    assert_eq!(
                        error,
                        "O espaço de trabalho excede o limite de armazenamento local desta versão.",
                        "{mode} {size} {command}"
                    );
                    (error.to_string(), true)
                }
            };
            let measurement = json!({
                "command": command, "ms": ms, "requestBytes": request_bytes,
                "replyBytes": json_reply.len(), "limit": limit,
            });
            writeln!(reply, "[{measurement},{json_reply}]").unwrap();
        }
    }
    assert!(child.wait().unwrap().success(), "{size} {mode}");
    assert!(
        verified,
        "{size} {mode}: workspace verification was skipped"
    );
    assert_eq!(scenarios, if mode == "local" { 1 } else { 8 });
}

fn count(db: &Connection, query: &str) -> u64 {
    db.query_row(query, [], |row| row.get(0)).unwrap()
}
