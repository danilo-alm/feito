//! MCP access for assistants on this computer.
//!
//! The client starts `feito-desktop --mcp`, which speaks MCP over stdio and forwards each tool
//! call to the open app through a local endpoint of the same user. Only the app reads and writes
//! workspaces. `feito-desktop --mcp https://server` sends the calls to that Feito server instead,
//! with the access key in the environment, and does not need the app open.

use std::{
    collections::HashMap,
    io::{self, BufRead, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{async_runtime::JoinHandle, ipc::Channel, AppHandle, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    sync::oneshot,
    task::JoinSet,
    time::timeout,
};

use crate::server::{https_client, read_response, server_origin};

const TOOLS: &str = include_str!("../../src/mcp/tools.json");
const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS: &str =
    "Feito is the user's personal task app. Every result names the workspace \
it comes from: \"local\", on this computer, or the address of a Feito server. Use ids returned by the \
tools. Dates are civil dates in the workspace time zone; referenceDate is its \
current date.";
const APP_UNAVAILABLE: &str = "Feito is not available. Ask the user to open the Feito desktop app \
and turn on MCP access in Settings > MCP.";
const NO_ANSWER: &str =
    "Feito did not answer in time. A change may have been saved; check before trying again.";
const SERVER_UNREACHABLE: &str =
    "The Feito server could not be reached. Nothing was changed. Check the connection and try again.";
const KEY_REJECTED: &str =
    "The Feito server did not accept the access key. Ask the user to connect \
this assistant again in the Feito desktop app, in Settings > MCP.";
const MCP_MISSING: &str =
    "This Feito server does not offer MCP access. Ask the user to update the server.";
pub const KEY_VARIABLE: &str = "FEITO_MCP_KEY";
const MAX_CALL_BYTES: u64 = 1024 * 1024;
const MAX_RESULT_BYTES: u64 = 32 * 1024 * 1024;
const CALL_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone, Serialize, Deserialize)]
struct ToolCall {
    name: String,
    #[serde(default)]
    arguments: Value,
}

#[derive(Clone, Serialize)]
pub struct ToolRequest {
    id: u32,
    #[serde(flatten)]
    call: ToolCall,
}

#[cfg(unix)]
mod endpoint {
    use super::*;
    use crate::workspace::private_directory;
    use std::{fs, os::unix::fs::PermissionsExt};
    use tokio::net::{UnixListener, UnixStream};

    /// A socket in the private data directory, so other users cannot reach it.
    pub fn address(identifier: &str) -> Option<PathBuf> {
        Some(dirs::data_local_dir()?.join(identifier).join("mcp.sock"))
    }

    pub struct Listener {
        socket: UnixListener,
        address: PathBuf,
    }

    impl Listener {
        pub async fn bind(address: PathBuf) -> io::Result<Self> {
            // On the first run, the WebView may start this before the workspace is created.
            if let Some(directory) = address.parent() {
                private_directory().recursive(true).create(directory)?;
            }
            if UnixStream::connect(&address).await.is_ok() {
                return Err(io::ErrorKind::AddrInUse.into());
            }
            // A crash leaves the file behind.
            match fs::remove_file(&address) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
            let socket = UnixListener::bind(&address)?;
            let listener = Self { socket, address };
            fs::set_permissions(&listener.address, fs::Permissions::from_mode(0o600))?;
            Ok(listener)
        }

        pub async fn accept(&mut self) -> io::Result<UnixStream> {
            Ok(self.socket.accept().await?.0)
        }
    }

    impl Drop for Listener {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.address);
        }
    }

    pub async fn connect(address: PathBuf) -> io::Result<UnixStream> {
        UnixStream::connect(address).await
    }
}

#[cfg(windows)]
mod endpoint {
    use super::*;
    use tokio::net::windows::named_pipe::{
        ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
    };

    const ERROR_PIPE_BUSY: i32 = 231;

    /// The default pipe permissions let only this user, administrators, and the system write.
    pub fn address(identifier: &str) -> Option<PathBuf> {
        let user = std::env::var("USERNAME").ok()?;
        Some(format!(r"\\.\pipe\{identifier}-mcp-{user}").into())
    }

    pub struct Listener {
        next: NamedPipeServer,
        address: PathBuf,
    }

    impl Listener {
        pub async fn bind(address: PathBuf) -> io::Result<Self> {
            let next = ServerOptions::new()
                .first_pipe_instance(true)
                .create(&address)?;
            Ok(Self { next, address })
        }

        pub async fn accept(&mut self) -> io::Result<NamedPipeServer> {
            self.next.connect().await?;
            let next = ServerOptions::new().create(&self.address)?;
            Ok(std::mem::replace(&mut self.next, next))
        }
    }

    pub async fn connect(address: PathBuf) -> io::Result<NamedPipeClient> {
        for _ in 0..20 {
            match ClientOptions::new().open(&address) {
                Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY) => {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
                result => return result,
            }
        }
        Err(io::ErrorKind::TimedOut.into())
    }
}

async fn read_line(stream: impl AsyncRead + Unpin, limit: u64) -> io::Result<Vec<u8>> {
    let mut line = Vec::new();
    BufReader::new(stream.take(limit))
        .read_until(b'\n', &mut line)
        .await?;
    if line.pop() != Some(b'\n') {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(line)
}

async fn write_line(stream: &mut (impl AsyncWrite + Unpin), value: &Value) -> io::Result<()> {
    let mut line = serde_json::to_vec(value)?;
    line.push(b'\n');
    stream.write_all(&line).await?;
    stream.flush().await
}

/// Calls waiting for an answer from the WebView.
#[derive(Clone, Default)]
struct Pending {
    next: Arc<AtomicU32>,
    calls: Arc<Mutex<HashMap<u32, oneshot::Sender<Value>>>>,
}

impl Pending {
    async fn ask(&self, call: ToolCall, send: impl FnOnce(ToolRequest) -> bool) -> Option<Value> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (sender, receiver) = oneshot::channel();
        self.calls.lock().ok()?.insert(id, sender);
        let answer = if send(ToolRequest { id, call }) {
            timeout(CALL_TIMEOUT, receiver)
                .await
                .ok()
                .and_then(Result::ok)
        } else {
            None
        };
        if let Ok(mut calls) = self.calls.lock() {
            calls.remove(&id);
        }
        answer
    }

    fn answer(&self, id: u32, result: Value) {
        let call = self
            .calls
            .lock()
            .ok()
            .and_then(|mut calls| calls.remove(&id));
        if let Some(call) = call {
            let _ = call.send(result);
        }
    }
}

async fn serve(
    mut listener: endpoint::Listener,
    pending: Pending,
    send: impl Fn(ToolRequest) -> bool + Clone + Send + 'static,
) {
    // Dropping the set with this task also ends the open connections.
    let mut connections = JoinSet::new();
    loop {
        let Ok(mut stream) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        };
        while connections.try_join_next().is_some() {}
        let (pending, send) = (pending.clone(), send.clone());
        connections.spawn(async move {
            let Ok(Ok(line)) = timeout(CALL_TIMEOUT, read_line(&mut stream, MAX_CALL_BYTES)).await
            else {
                return;
            };
            let Ok(call) = serde_json::from_slice(&line) else {
                return;
            };
            let result = pending.ask(call, send).await;
            let result = result.unwrap_or_else(|| tool_error(NO_ANSWER));
            let _ = write_line(&mut stream, &result).await;
        });
    }
}

#[derive(Default)]
pub struct McpServer {
    listener: tokio::sync::Mutex<Option<JoinHandle<()>>>,
    pending: Pending,
}

impl McpServer {
    async fn stop(listener: &mut Option<JoinHandle<()>>) {
        if let Some(task) = listener.take() {
            task.abort();
            // The address is free only after the task is dropped.
            let _ = task.await;
        }
    }
}

/// `tauri dev` without the overlay shares the packaged identifier, but not its data.
pub fn identifier(configured: &str) -> String {
    if cfg!(dev) && configured == "app.feito.desktop" {
        "app.feito.desktop.dev".into()
    } else {
        configured.into()
    }
}

#[tauri::command]
pub async fn start_mcp(
    app: AppHandle,
    server: State<'_, McpServer>,
    channel: Channel<ToolRequest>,
) -> Result<(), String> {
    const ERROR: &str = "Não foi possível ativar o acesso MCP neste computador.";
    let address = endpoint::address(&identifier(&app.config().identifier)).ok_or(ERROR)?;
    let mut current = server.listener.lock().await;
    McpServer::stop(&mut current).await;
    let listener = endpoint::Listener::bind(address).await.map_err(|error| {
        // Windows reports a pipe that already has an owner as a denied access.
        match error.kind() {
            io::ErrorKind::AddrInUse | io::ErrorKind::PermissionDenied => {
                "O acesso MCP já está ativo em outra janela do Feito."
            }
            _ => ERROR,
        }
    })?;
    let pending = server.pending.clone();
    *current = Some(tauri::async_runtime::spawn(serve(
        listener,
        pending,
        move |request| channel.send(request).is_ok(),
    )));
    Ok(())
}

#[tauri::command]
pub async fn stop_mcp(server: State<'_, McpServer>) -> Result<(), String> {
    McpServer::stop(&mut *server.listener.lock().await).await;
    Ok(())
}

#[tauri::command]
pub fn answer_mcp(app: AppHandle, id: u32, result: Value) {
    app.state::<McpServer>().pending.answer(id, result);
}

/// The path that clients run. An AppImage is mounted at a different path each time it opens.
#[tauri::command]
pub fn mcp_command() -> Result<String, String> {
    std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .and_then(|path| path.into_os_string().into_string().ok())
        .ok_or_else(|| "Não foi possível localizar o executável do Feito.".into())
}

fn tool_error(message: &str) -> Value {
    json!({ "content": [{ "type": "text", "text": message }], "isError": true })
}

async fn forward(address: Option<PathBuf>, call: &ToolCall) -> Value {
    let Some(address) = address else {
        return tool_error(APP_UNAVAILABLE);
    };
    let Ok(mut stream) = endpoint::connect(address).await else {
        return tool_error(APP_UNAVAILABLE);
    };
    let answer = timeout(CALL_TIMEOUT + Duration::from_secs(5), async {
        write_line(&mut stream, &json!(call)).await?;
        let line = read_line(&mut stream, MAX_RESULT_BYTES).await?;
        Ok::<Value, io::Error>(serde_json::from_slice(&line)?)
    });
    match answer.await {
        Ok(Ok(result)) => result,
        _ => tool_error(NO_ANSWER),
    }
}

/// Where the stdio side sends the calls.
#[derive(Clone)]
enum Target {
    App(Option<PathBuf>),
    Server(Option<Server>),
}

#[derive(Clone)]
struct Server {
    client: reqwest::Client,
    origin: reqwest::Url,
    key: String,
}

impl Server {
    fn new(origin: &str, key: &str) -> Option<Self> {
        Some(Self {
            client: https_client().timeout(CALL_TIMEOUT).build().ok()?,
            origin: server_origin(origin).ok()?,
            key: format!("Bearer {key}"),
        })
    }

    async fn call(&self, call: &ToolCall) -> Value {
        let request = self
            .client
            .post(self.origin.join("/api/mcp").expect("valid path"))
            .header(AUTHORIZATION, &self.key)
            .header(ACCEPT, "application/json, text/event-stream")
            .header(CONTENT_TYPE, "application/json")
            .body(
                json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": call })
                    .to_string(),
            );
        let response = match request.send().await {
            Ok(response) => response,
            Err(error) if error.is_connect() => return tool_error(SERVER_UNREACHABLE),
            Err(_) => return tool_error(NO_ANSWER),
        };
        match read_response(response).await {
            Ok(response) => server_result(response.status, response.body),
            Err(_) => tool_error(NO_ANSWER),
        }
    }
}

fn server_result(status: u16, body: Option<Value>) -> Value {
    match status {
        200 => body
            .and_then(|mut body| body.get_mut("result").map(Value::take))
            .unwrap_or_else(|| tool_error(NO_ANSWER)),
        401 | 403 => tool_error(KEY_REJECTED),
        404 | 405 => tool_error(MCP_MISSING),
        _ => tool_error(NO_ANSWER),
    }
}

/// Best effort: a key that stays behind can be revoked in the settings.
pub async fn revoke_key(origin: &str, key: &str) {
    if let Some(server) = Server::new(origin, key) {
        let url = server.origin.join("/api/v1/mcp-keys/current");
        let _ = server
            .client
            .delete(url.expect("valid path"))
            .header(AUTHORIZATION, &server.key)
            .timeout(Duration::from_secs(10))
            .send()
            .await;
    }
}

impl Target {
    async fn call(&self, call: &ToolCall) -> Value {
        match self {
            Self::App(address) => forward(address.clone(), call).await,
            Self::Server(Some(server)) => server.call(call).await,
            Self::Server(None) => tool_error(KEY_REJECTED),
        }
    }
}

enum Reply {
    Nothing,
    Now(Value),
    Call(Value, ToolCall),
}

fn failure(id: Value, code: i32, message: &str) -> Reply {
    Reply::Now(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }))
}

fn reply(line: &str) -> Reply {
    let Ok(message) = serde_json::from_str::<Value>(line) else {
        return failure(Value::Null, -32700, "Parse error");
    };
    let Some(method) = message["method"].as_str() else {
        return failure(Value::Null, -32600, "Invalid request");
    };
    let Some(id) = message.get("id").cloned() else {
        return Reply::Nothing;
    };
    let params = &message["params"];
    let result = match method {
        "initialize" => {
            let requested = params["protocolVersion"].as_str();
            let version = PROTOCOL_VERSIONS
                .into_iter()
                .find(|version| Some(*version) == requested)
                .unwrap_or(PROTOCOL_VERSIONS[0]);
            json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "feito", "title": "Feito", "version": env!("CARGO_PKG_VERSION") },
                "instructions": INSTRUCTIONS,
            })
        }
        "ping" => json!({}),
        "tools/list" => {
            let tools: Value = serde_json::from_str(TOOLS).expect("valid tool definitions");
            json!({ "tools": tools })
        }
        "tools/call" => {
            return match serde_json::from_value(params.clone()) {
                Ok(call) => Reply::Call(id, call),
                Err(_) => failure(id, -32602, "Invalid params"),
            };
        }
        _ => return failure(id, -32601, "Method not found"),
    };
    Reply::Now(json!({ "jsonrpc": "2.0", "id": id, "result": result }))
}

fn print(message: &Value) {
    let mut output = io::stdout().lock();
    let _ = writeln!(output, "{message}").and_then(|()| output.flush());
}

/// Runs the stdio side until the client closes the input.
pub fn run_stdio(identifier: &str, server: Option<String>) {
    let target = match server {
        None => Target::App(endpoint::address(identifier)),
        Some(origin) => Target::Server(
            std::env::var(KEY_VARIABLE)
                .ok()
                .and_then(|key| Server::new(&origin, &key)),
        ),
    };
    let mut calls = Vec::new();
    for line in io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        match reply(&line) {
            Reply::Nothing => {}
            Reply::Now(message) => print(&message),
            Reply::Call(id, call) => {
                let target = target.clone();
                calls.retain(|call: &JoinHandle<()>| !call.inner().is_finished());
                calls.push(tauri::async_runtime::spawn(async move {
                    let result = target.call(&call).await;
                    print(&json!({ "jsonrpc": "2.0", "id": id, "result": result }));
                }));
            }
        }
    }
    tauri::async_runtime::block_on(async {
        for call in calls {
            let _ = call.await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now(line: &str) -> Value {
        match reply(line) {
            Reply::Now(message) => message,
            _ => panic!("expected an immediate reply"),
        }
    }

    #[test]
    fn answers_the_handshake_and_tool_list_without_the_app() {
        let hello = now(
            r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#,
        );
        assert_eq!(hello["id"], 0);
        assert_eq!(hello["result"]["protocolVersion"], "2025-03-26");
        let unknown = now(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}"#,
        );
        assert_eq!(unknown["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);

        let list = now(r#"{"jsonrpc":"2.0","id":"a","method":"tools/list"}"#);
        assert_eq!(list["id"], "a");
        assert!(list["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|tool| tool["name"] == "create_task"));

        assert!(matches!(
            reply(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#),
            Reply::Nothing
        ));
        assert_eq!(now("{")["error"]["code"], -32700);
        assert_eq!(
            now(r#"{"jsonrpc":"2.0","id":2,"method":"other"}"#)["error"]["code"],
            -32601
        );
        assert_eq!(
            now(r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{}}"#)["error"]["code"],
            -32602
        );
    }

    #[test]
    fn explains_why_a_server_call_failed() {
        let result = json!({ "content": [] });
        let body = json!({ "jsonrpc": "2.0", "id": 1, "result": result });
        assert_eq!(server_result(200, Some(body)), result);
        assert_eq!(server_result(200, None), tool_error(NO_ANSWER));
        assert_eq!(server_result(401, None), tool_error(KEY_REJECTED));
        assert_eq!(server_result(404, None), tool_error(MCP_MISSING));
        assert_eq!(server_result(502, None), tool_error(NO_ANSWER));

        let call = ToolCall {
            name: "get_today".into(),
            arguments: Value::Null,
        };
        tauri::async_runtime::block_on(async {
            assert!(Server::new("http://127.0.0.1:1", "key").is_none());
            let closed = Target::Server(Server::new("https://127.0.0.1:1", "key"));
            assert_eq!(closed.call(&call).await, tool_error(SERVER_UNREACHABLE));
        });
    }

    #[cfg(unix)]
    #[test]
    fn forwards_calls_to_the_open_app_and_reports_when_it_is_closed() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().unwrap();
        let address = directory.path().join("new/mcp.sock");
        tauri::async_runtime::block_on(async {
            drop(endpoint::Listener::bind(address.clone()).await.unwrap());
        });
        // What a crash leaves behind.
        drop(std::os::unix::net::UnixListener::bind(&address).unwrap());
        let call = |name: &str| ToolCall {
            name: name.into(),
            arguments: json!({ "title": "Comprar café" }),
        };

        tauri::async_runtime::block_on(async {
            let closed = forward(Some(address.clone()), &call("create_task")).await;
            assert_eq!(closed, tool_error(APP_UNAVAILABLE));

            let listener = endpoint::Listener::bind(address.clone()).await.unwrap();
            let mode = std::fs::metadata(&address).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
            assert!(endpoint::Listener::bind(address.clone()).await.is_err());

            let pending = Pending::default();
            let app = pending.clone();
            let server = tauri::async_runtime::spawn(serve(listener, pending, move |request| {
                app.answer(request.id, json!(request));
                true
            }));
            let first = forward(Some(address.clone()), &call("create_task")).await;
            let second = forward(Some(address.clone()), &call("get_today")).await;
            assert_eq!(first["name"], "create_task");
            assert_eq!(first["arguments"]["title"], "Comprar café");
            assert_eq!(second["name"], "get_today");
            assert_ne!(first["id"], second["id"]);

            McpServer::stop(&mut Some(server)).await;
            assert!(!address.exists());
        });
    }
}
