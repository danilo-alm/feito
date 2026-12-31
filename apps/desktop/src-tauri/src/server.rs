use std::{collections::HashMap, time::Duration};

use cookie::Cookie;
use reqwest::{
    header::{
        HeaderMap, HeaderValue, ACCEPT, CACHE_CONTROL, CONTENT_TYPE, COOKIE, ORIGIN, SET_COOKIE,
    },
    redirect::Policy,
    Client, Method, StatusCode, Url,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{
    async_runtime::JoinHandle,
    ipc::{Channel, InvokeBody, InvokeResponseBody, Request},
    AppHandle, Manager, State,
};
use tokio::sync::Mutex;
use zeroize::Zeroizing;

use crate::workspace::WorkspaceStore;

/// Public: answers with the installation version, checked before signing in and syncing.
const HEALTH_PATH: &str = "/api/health/live";
const LOGIN_PATH: &str = "/api/v1/auth/login";
const LOGOUT_PATH: &str = "/api/v1/auth/logout";
const PASSWORD_PATH: &str = "/api/v1/auth/password";
const SESSION_PATH: &str = "/api/v1/auth/session";
const SYNC_PATH: &str = "/api/v1/desktop-sync";
const EVENTS_PATH: &str = "/api/v1/product-events";
const PROJECTS_PATH: &str = "/api/v1/projects/";
const IMPORT_PATH: &str = "/api/v1/import/";
const TASKS_PATH: &str = "/api/v1/tasks/";
const ATTACHMENTS_PATH: &str = "/api/v1/attachments/";
const MCP_KEYS_PATH: &str = "/api/v1/mcp-keys";
const STORAGE_PATH: &str = "/api/v1/storage";
const PASSWORD_NOTICE_PATH: &str = "/api/v1/auth/password-notice";
const ADMIN_PATH: &str = "/api/v1/admin/";
const SESSION_COOKIE: &str = "__Secure-feito.session_token";
const SESSION_VAULT_ERROR: &str = "Não foi possível acessar a sessão do Feito no cofre do sistema.";
const MAX_REQUEST_BYTES: usize = 1024 * 1024;
const MAX_IMPORT_BYTES: usize = 32 * 1024 * 1024;
const IMPORT_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
/// The largest limit an installation can configure.
pub const MAX_ATTACHMENT_BYTES: usize = 200 * 1024 * 1024;
const ATTACHMENT_TIMEOUT: Duration = Duration::from_secs(300);
const ATTACHMENT_ERROR: &str = "O anexo solicitado é inválido.";
const CONNECTION_ERROR: &str = "Não foi possível conectar ao servidor Feito por HTTPS.";
const RESPONSE_ERROR: &str = "O servidor não retornou uma resposta válida do Feito.";

pub struct ServerSessions {
    store: WorkspaceStore,
    state: Mutex<SessionState>,
    event_stream: Mutex<Option<(u32, JoinHandle<()>)>>,
}

#[derive(Default)]
struct SessionState {
    client: Option<Client>,
    cookies: HashMap<String, Option<HeaderValue>>,
}

impl ServerSessions {
    pub fn new(store: WorkspaceStore) -> Self {
        Self {
            store,
            state: Mutex::new(SessionState::default()),
            event_stream: Mutex::new(None),
        }
    }

    async fn update_cookie(
        &self,
        state: &mut SessionState,
        origin: String,
        value: Option<Zeroizing<Vec<u8>>>,
    ) -> Result<(), &'static str> {
        let header = match value.as_ref() {
            Some(value) => Some(cookie_header(value)?),
            None => None,
        };
        let store = self.store.clone();
        let credential_origin = origin.clone();
        // Disable a signed-out or expired cookie for this process even if the vault is unavailable.
        if value.is_none() {
            state.cookies.insert(origin.clone(), None);
        }
        tauri::async_runtime::spawn_blocking(move || {
            store
                .write_session(&credential_origin, value.as_ref().map(|value| &value[..]))
                .map_err(|_| SESSION_VAULT_ERROR)
        })
        .await
        .map_err(|_| SESSION_VAULT_ERROR)??;
        state.cookies.insert(origin, header);
        Ok(())
    }

    /// Keeps the cookie renewed by a reply that ran outside the session lock, unless a sign-out or
    /// another reply replaced the one it was sent with. The server still accepts the previous
    /// cookie, so a failure here does not fail the request.
    async fn keep_renewed(&self, origin: &str, sent: &HeaderValue, response: &reqwest::Response) {
        if response.status() == StatusCode::UNAUTHORIZED {
            return;
        }
        let Ok(cookie) = received_session(response.headers()) else {
            return;
        };
        let mut state = self.state.lock().await;
        if matches!(state.cookies.get(origin), Some(Some(current)) if current == sent) {
            let _ = self
                .update_cookie(&mut state, origin.to_owned(), Some(cookie))
                .await;
        }
    }

    async fn cookie(
        &self,
        state: &mut SessionState,
        origin: &str,
    ) -> Result<Option<HeaderValue>, &'static str> {
        if let Some(cookie) = state.cookies.get(origin) {
            return Ok(cookie.clone());
        }
        let store = self.store.clone();
        let credential_origin = origin.to_owned();
        let cookie = tauri::async_runtime::spawn_blocking(move || {
            store
                .read_session(&credential_origin)
                .map_err(|_| SESSION_VAULT_ERROR)?
                .map(|secret| cookie_header(&secret))
                .transpose()
        })
        .await
        .map_err(|_| SESSION_VAULT_ERROR)??;
        state.cookies.insert(origin.to_owned(), cookie.clone());
        Ok(cookie)
    }
}

#[derive(Serialize)]
pub struct ServerResponse {
    pub status: u16,
    pub body: Option<Value>,
}

pub fn server_origin(input: &str) -> Result<Url, &'static str> {
    let origin_error = "Informe uma origem HTTPS, como https://feito.exemplo.com.";
    let authority = input
        .strip_prefix("https://")
        .ok_or(origin_error)?
        .trim_end_matches('/');
    if authority.is_empty()
        || authority.contains(['/', '\\', '?', '#', '@', '%'])
        || input.chars().any(|c| c.is_control() || c.is_whitespace())
        || input.len() > 2048
    {
        return Err(origin_error);
    }
    let url = Url::parse(input).map_err(|_| origin_error)?;
    if url.path() != "/" || url.host_str().is_none() {
        return Err(origin_error);
    }
    Ok(url)
}

pub fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

fn is_project_share_route(route: &str) -> bool {
    route
        .strip_prefix(PROJECTS_PATH)
        .and_then(|path| path.strip_suffix("/share"))
        .is_some_and(is_uuid)
}

/// Receipts are read with GET. Previews and confirmations upload the chosen file with POST.
fn is_mcp_key_route(route: &str) -> bool {
    route
        .strip_prefix(MCP_KEYS_PATH)
        .and_then(|id| id.strip_prefix('/'))
        .is_some_and(is_uuid)
}

fn import_method(route: &str) -> Option<Method> {
    let path = route.strip_prefix(IMPORT_PATH)?;
    if path.strip_prefix("operations/").is_some_and(is_uuid) {
        return Some(Method::GET);
    }
    let action = match path.strip_prefix("sources/") {
        Some(source) => {
            let (source, action) = source.split_once('/')?;
            if source.is_empty()
                || !source
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
            {
                return None;
            }
            action
        }
        None => path,
    };
    matches!(action, "preview" | "confirm").then_some(Method::POST)
}

/// The list, the thumbnail and the removal carry JSON. File bytes use their own commands.
fn attachment_method(route: &str) -> Option<Method> {
    let is_list = route
        .strip_prefix(TASKS_PATH)
        .and_then(|path| path.strip_suffix("/attachments"))
        .is_some_and(is_uuid);
    if is_list {
        return Some(Method::GET);
    }
    let item = route.strip_prefix(ATTACHMENTS_PATH)?;
    if item.strip_suffix("/thumbnail").is_some_and(is_uuid) {
        return Some(Method::PUT);
    }
    is_uuid(item).then_some(Method::DELETE)
}

/// The administration checks the account and its password on the server for every request.
fn is_admin_request(method: &Method, route: &str, query: Option<&str>) -> bool {
    let Some(path) = route.strip_prefix(ADMIN_PATH) else {
        return false;
    };
    let parts: Vec<&str> = path.split('/').collect();
    if let ["accounts", id, "events"] = parts[..] {
        return *method == Method::GET
            && is_uuid(id)
            && query
                .and_then(|query| query.strip_prefix("page="))
                .is_some_and(|page| page.parse::<u32>().is_ok());
    }
    query.is_none()
        && match parts[..] {
            ["overview" | "installation"] => *method == Method::GET,
            ["unlock" | "events" | "groups" | "invites"] => *method == Method::POST,
            ["accounts", id] => {
                matches!(*method, Method::GET | Method::PATCH | Method::DELETE) && is_uuid(id)
            }
            ["accounts", id, "password-link" | "sign-out"] | ["invites", id, "renew"] => {
                *method == Method::POST && is_uuid(id)
            }
            ["groups", id] => matches!(*method, Method::PATCH | Method::DELETE) && is_uuid(id),
            ["invites", id] => *method == Method::DELETE && is_uuid(id),
            _ => false,
        }
}

/// The space of the attachments, its cleanup and the rule that cleans it up by itself.
fn is_storage_request(method: &Method, route: &str, query: Option<&str>) -> bool {
    match route.strip_prefix(STORAGE_PATH) {
        Some("") => *method == Method::GET && query.is_none(),
        Some("/removal") => match *method {
            Method::GET => query
                .and_then(|query| query.strip_prefix("olderThanDays="))
                .is_some_and(|days| days.parse::<u16>().is_ok()),
            Method::POST => query.is_none(),
            _ => false,
        },
        Some("/retention") => *method == Method::PUT && query.is_none(),
        _ => false,
    }
}

fn request_url(mut url: Url, method: &Method, path: &str) -> Result<Url, &'static str> {
    let (route, query) = match path.split_once('?') {
        Some((route, query)) => (route, Some(query)),
        None => (path, None),
    };
    let allowed = match route {
        LOGIN_PATH | LOGOUT_PATH | PASSWORD_PATH => method == Method::POST && query.is_none(),
        HEALTH_PATH | SESSION_PATH => method == Method::GET && query.is_none(),
        SYNC_PATH => method == Method::GET || (method == Method::POST && query.is_none()),
        PASSWORD_NOTICE_PATH => method == Method::DELETE && query.is_none(),
        MCP_KEYS_PATH => matches!(*method, Method::GET | Method::POST) && query.is_none(),
        _ if route.starts_with(ADMIN_PATH) => is_admin_request(method, route, query),
        _ if route.starts_with(STORAGE_PATH) => is_storage_request(method, route, query),
        _ => {
            query.is_none()
                && ((matches!(*method, Method::GET | Method::PUT | Method::DELETE)
                    && is_project_share_route(route))
                    || (*method == Method::DELETE && is_mcp_key_route(route))
                    || import_method(route).as_ref() == Some(method)
                    || attachment_method(route).as_ref() == Some(method))
        }
    };
    if !allowed
        || path.len() > 2048
        || path.contains('#')
        || path.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err("A rota solicitada não está disponível no Feito desktop.");
    }
    url.set_path(route);
    url.set_query(query);
    Ok(url)
}

pub fn https_client() -> reqwest::ClientBuilder {
    Client::builder()
        .https_only(true)
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
}

fn new_client() -> Result<Client, &'static str> {
    https_client()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| CONNECTION_ERROR)
}

fn cookie_header(value: &[u8]) -> Result<HeaderValue, &'static str> {
    let valid = !value.is_empty()
        && value.len() <= 2048
        && value.iter().all(|byte| {
            matches!(
                byte,
                0x21 | 0x23..=0x2b | 0x2d..=0x3a | 0x3c..=0x5b | 0x5d..=0x7e
            )
        });
    if !valid {
        return Err(RESPONSE_ERROR);
    }
    let mut bytes = Zeroizing::new(format!("{SESSION_COOKIE}=").into_bytes());
    bytes.extend_from_slice(value);
    let mut header = HeaderValue::from_bytes(&bytes).map_err(|_| RESPONSE_ERROR)?;
    header.set_sensitive(true);
    Ok(header)
}

fn received_session(headers: &HeaderMap) -> Result<Zeroizing<Vec<u8>>, &'static str> {
    let cookie = headers
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|raw| Cookie::parse(raw.to_str().ok()?).ok())
        .find(|cookie| cookie.name() == SESSION_COOKIE)
        .ok_or(RESPONSE_ERROR)?;
    if cookie.secure() != Some(true)
        || cookie.http_only() != Some(true)
        || cookie.domain().is_some()
        || cookie.path() != Some("/")
    {
        return Err(RESPONSE_ERROR);
    }
    Ok(Zeroizing::new(cookie.value().as_bytes().to_vec()))
}

pub async fn read_response(
    mut response: reqwest::Response,
) -> Result<ServerResponse, &'static str> {
    let status = response.status();
    if status.is_redirection() && status != StatusCode::NOT_MODIFIED {
        return Err("O servidor Feito redirecionou a requisição. Confira o endereço informado.");
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_RESPONSE_BYTES as u64)
    {
        return Err("A resposta do servidor Feito excede o limite desta versão.");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| CONNECTION_ERROR)? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("A resposta do servidor Feito excede o limite desta versão.");
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = if bytes.is_empty() {
        None
    } else if let Ok(body) = serde_json::from_slice(&bytes) {
        Some(body)
    } else if status.is_success() {
        return Err(RESPONSE_ERROR);
    } else {
        // Reverse proxies may return HTML on errors. The bridge only forwards structured API data.
        None
    };
    Ok(ServerResponse {
        status: status.as_u16(),
        body,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportUpload {
    operation_id: String,
    preview_token: Option<String>,
    /// Só na confirmação de um backup: juntar ou substituir, e quais preferências ficam.
    #[serde(default)]
    restore: Option<RestoreChoice>,
}

#[derive(Deserialize)]
pub struct RestoreChoice {
    mode: RestoreMode,
    preferences: RestorePreferences,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum RestoreMode {
    Merge,
    Replace,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum RestorePreferences {
    Current,
    Backup,
}

fn import_headers(upload: &ImportUpload) -> Result<HeaderMap, &'static str> {
    const ERROR: &str = "A importação solicitada é inválida.";
    if !is_uuid(&upload.operation_id) {
        return Err(ERROR);
    }
    let mut headers = HeaderMap::new();
    headers.insert(
        "x-operation-id",
        HeaderValue::from_str(&upload.operation_id).map_err(|_| ERROR)?,
    );
    if let Some(token) = &upload.preview_token {
        if token.len() > 4096 {
            return Err(ERROR);
        }
        let mut token = HeaderValue::from_str(token).map_err(|_| ERROR)?;
        token.set_sensitive(true);
        headers.insert("x-preview-token", token);
    }
    if let Some(choice) = &upload.restore {
        let mode = match choice.mode {
            RestoreMode::Merge => "merge",
            RestoreMode::Replace => "replace",
        };
        let preferences = match choice.preferences {
            RestorePreferences::Current => "current",
            RestorePreferences::Backup => "backup",
        };
        headers.insert("x-restore-mode", HeaderValue::from_static(mode));
        headers.insert(
            "x-restore-preferences",
            HeaderValue::from_static(preferences),
        );
    }
    Ok(headers)
}

fn unauthenticated() -> ServerResponse {
    ServerResponse {
        status: StatusCode::UNAUTHORIZED.as_u16(),
        body: Some(json!({
            "error": {
                "code": "UNAUTHENTICATED",
                "message": "Entre de novo para sincronizar com este servidor."
            }
        })),
    }
}

#[tauri::command]
pub async fn server_request(
    sessions: State<'_, ServerSessions>,
    origin: String,
    method: String,
    path: String,
    body: Option<Value>,
    upload: Option<ImportUpload>,
) -> Result<ServerResponse, String> {
    let url = server_origin(&origin)?;
    let origin = url.origin().ascii_serialization();
    let method =
        Method::from_bytes(method.as_bytes()).map_err(|_| "O método da requisição é inválido.")?;
    let url = request_url(url, &method, &path)?;
    if body.is_some()
        && (method == Method::GET
            || is_project_share_route(url.path())
            || (method != Method::PUT && attachment_method(url.path()).is_some()))
    {
        return Err("Esta requisição ao servidor Feito não aceita um corpo.".into());
    }

    let is_import = import_method(url.path()) == Some(Method::POST);
    if is_import != upload.is_some() {
        return Err("A importação solicitada é inválida.".into());
    }
    let import_headers = upload.as_ref().map(import_headers).transpose()?;

    let is_login = url.path() == LOGIN_PATH;
    let is_logout = url.path() == LOGOUT_PATH;
    // The version check needs no session and never carries the cookie.
    let is_public = url.path() == HEALTH_PATH;
    let mut state = sessions.state.lock().await;
    let cookie = if is_login || is_public {
        None
    } else {
        sessions.cookie(&mut state, &origin).await?
    };
    if is_logout {
        sessions
            .update_cookie(&mut state, origin.clone(), None)
            .await?;
        if cookie.is_none() {
            return Ok(ServerResponse {
                status: StatusCode::NO_CONTENT.as_u16(),
                body: None,
            });
        }
    } else if !is_login && !is_public && cookie.is_none() {
        return Ok(unauthenticated());
    }

    let client = match &state.client {
        Some(client) => client.clone(),
        None => {
            let client = new_client()?;
            state.client = Some(client.clone());
            client
        }
    };
    let mut request = client
        .request(method, url.clone())
        .header(ORIGIN, &origin)
        .header(ACCEPT, "application/json")
        .header(CACHE_CONTROL, "no-store");
    if let Some(cookie) = cookie {
        request = request.header(COOKIE, cookie);
    }
    if let Some(body) = body {
        let (bytes, limit) = match body {
            // The preview token is bound to the exact text of the file.
            Value::String(file) if is_import => (file.into_bytes(), MAX_IMPORT_BYTES),
            body => (
                serde_json::to_vec(&body).map_err(|_| "O corpo da requisição é inválido.")?,
                MAX_REQUEST_BYTES,
            ),
        };
        if bytes.len() > limit {
            return Err("A requisição excede o limite desta versão.".into());
        }
        request = request.header(CONTENT_TYPE, "application/json").body(bytes);
    }
    if let Some(headers) = import_headers {
        request = request.headers(headers).timeout(IMPORT_TIMEOUT);
    }
    let response = request.send().await.map_err(|_| CONNECTION_ERROR)?;
    let status = response.status();
    let login_cookie = if is_login && status == StatusCode::OK {
        Some(received_session(response.headers())?)
    } else {
        None
    };
    // Kept before the body, which may fail to arrive.
    if !is_public
        && !is_login
        && !is_logout
        && status != StatusCode::UNAUTHORIZED
        && response.headers().contains_key(SET_COOKIE)
    {
        let cookie = received_session(response.headers())?;
        sessions
            .update_cookie(&mut state, origin.clone(), Some(cookie))
            .await?;
    }
    let result = read_response(response).await?;
    if let Some(cookie) = login_cookie {
        sessions
            .update_cookie(&mut state, origin, Some(cookie))
            .await?;
    } else if !is_logout && !is_login && !is_public && status == StatusCode::UNAUTHORIZED {
        let _ = sessions.update_cookie(&mut state, origin, None).await;
    }
    Ok(result)
}

/// Sends one file request. The session lock is released first, so sync goes on during the transfer.
async fn send_attachment(
    sessions: &ServerSessions,
    origin: &str,
    method: Method,
    path: &str,
    prepare: impl FnOnce(reqwest::RequestBuilder) -> reqwest::RequestBuilder,
) -> Result<Option<reqwest::Response>, &'static str> {
    let mut url = server_origin(origin)?;
    let origin = url.origin().ascii_serialization();
    url.set_path(path);
    let (client, cookie) = {
        let mut state = sessions.state.lock().await;
        let Some(cookie) = sessions.cookie(&mut state, &origin).await? else {
            return Ok(None);
        };
        let client = match &state.client {
            Some(client) => client.clone(),
            None => state.client.insert(new_client()?).clone(),
        };
        (client, cookie)
    };
    let request = client
        .request(method, url)
        .header(ORIGIN, &origin)
        .header(CACHE_CONTROL, "no-store")
        .header(COOKIE, &cookie)
        .timeout(ATTACHMENT_TIMEOUT);
    let response = prepare(request)
        .send()
        .await
        .map_err(|_| CONNECTION_ERROR)?;
    sessions.keep_renewed(&origin, &cookie, &response).await;
    Ok(Some(response))
}

/// Raw IPC bodies arrive as a JSON array when the WebView cannot use the custom protocol.
pub fn raw_body(body: &InvokeBody) -> Option<Vec<u8>> {
    match body {
        InvokeBody::Raw(bytes) => Some(bytes.clone()),
        InvokeBody::Json(value) => serde_json::from_value(value.clone()).ok(),
    }
}

struct AttachmentUpload {
    origin: String,
    path: String,
    headers: HeaderMap,
}

fn attachment_upload(ipc: &HeaderMap) -> Result<AttachmentUpload, &'static str> {
    let value = |name: &str| {
        ipc.get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or(ATTACHMENT_ERROR)
    };
    let task = value("x-task-id")?;
    if !is_uuid(task) || !is_uuid(value("x-attachment-id")?) {
        return Err(ATTACHMENT_ERROR);
    }
    let mut headers = HeaderMap::new();
    let mut forward = |from: &str, to: reqwest::header::HeaderName| {
        let mut content = HeaderValue::from_str(value(from)?).map_err(|_| ATTACHMENT_ERROR)?;
        content.set_sensitive(true);
        headers.insert(to, content);
        Ok::<(), &'static str>(())
    };
    forward("x-attachment-id", "x-attachment-id".parse().unwrap())?;
    forward("x-file-name", "x-file-name".parse().unwrap())?;
    forward("x-content-type", CONTENT_TYPE)?;
    if ipc.contains_key("x-attachment-duration-ms") {
        forward(
            "x-attachment-duration-ms",
            "x-attachment-duration-ms".parse().unwrap(),
        )?;
    }
    Ok(AttachmentUpload {
        origin: value("x-origin")?.to_owned(),
        path: format!("{TASKS_PATH}{task}/attachments"),
        headers,
    })
}

#[tauri::command]
pub async fn upload_attachment(
    sessions: State<'_, ServerSessions>,
    request: Request<'_>,
) -> Result<ServerResponse, String> {
    let AttachmentUpload {
        origin,
        path,
        headers,
    } = attachment_upload(request.headers())?;
    let file = raw_body(request.body()).ok_or(ATTACHMENT_ERROR)?;
    if file.len() > MAX_ATTACHMENT_BYTES {
        return Err(ATTACHMENT_ERROR.into());
    }
    let response = send_attachment(&sessions, &origin, Method::POST, &path, |request| {
        request
            .header(ACCEPT, "application/json")
            .headers(headers)
            .body(file)
    })
    .await?;
    match response {
        Some(response) => Ok(read_response(response).await?),
        None => Ok(unauthenticated()),
    }
}

/// Answers with the file bytes, or with the JSON error of the server.
#[tauri::command]
pub async fn read_attachment(
    sessions: State<'_, ServerSessions>,
    origin: String,
    id: String,
) -> Result<InvokeResponseBody, String> {
    if !is_uuid(&id) {
        return Err(ATTACHMENT_ERROR.into());
    }
    let path = format!("{ATTACHMENTS_PATH}{id}/content");
    let failure = |reply: ServerResponse| {
        serde_json::to_string(&reply)
            .map(InvokeResponseBody::Json)
            .map_err(|_| RESPONSE_ERROR.to_owned())
    };
    let Some(mut response) =
        send_attachment(&sessions, &origin, Method::GET, &path, |request| request).await?
    else {
        return failure(unauthenticated());
    };
    if response.status() != StatusCode::OK {
        if response.status().is_success() {
            return Err(RESPONSE_ERROR.into());
        }
        return failure(read_response(response).await?);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| CONNECTION_ERROR)? {
        if bytes.len() + chunk.len() > MAX_ATTACHMENT_BYTES {
            return Err("O anexo excede o limite desta versão.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(InvokeResponseBody::Raw(bytes))
}

fn public_project_url(origin: &str, token: &str) -> Result<Url, &'static str> {
    let mut url = server_origin(origin)?;
    if !is_uuid(token) {
        return Err("O link público do projeto é inválido.");
    }
    url.set_path(&format!("/shared/{token}"));
    Ok(url)
}

#[tauri::command]
pub async fn open_public_project(origin: String, token: String) -> Result<(), String> {
    let url = public_project_url(&origin, &token)?;
    open_in_browser(url.into())
        .await
        .then_some(())
        .ok_or_else(|| "Não foi possível abrir a página pública no navegador.".into())
}

/// Changing the password happens on the server's own site.
#[tauri::command]
pub async fn open_password_page(origin: String) -> Result<(), String> {
    let mut url = server_origin(&origin)?;
    url.set_path("/change-password");
    open_in_browser(url.into())
        .await
        .then_some(())
        .ok_or_else(|| "Não foi possível abrir a página no navegador.".into())
}

#[tauri::command]
pub async fn open_feito_page(page: String) -> Result<(), String> {
    let url = match page.as_str() {
        "releases" => "https://github.com/danilo-alm/feito/releases",
        "guide" => "https://github.com/danilo-alm/feito/blob/main/docs/03-operations.md",
        _ => return Err("A página solicitada não existe.".into()),
    };
    open_in_browser(url.into())
        .await
        .then_some(())
        .ok_or_else(|| "Não foi possível abrir a página no navegador.".into())
}

#[tauri::command]
pub async fn open_support_page() -> Result<(), String> {
    open_in_browser("https://buymeacoffee.com/daniloalm".into())
        .await
        .then_some(())
        .ok_or_else(|| "Não foi possível abrir a página de apoio no navegador.".into())
}

async fn open_in_browser(url: String) -> bool {
    #[cfg(target_os = "macos")]
    let mut opener = std::process::Command::new("/usr/bin/open");
    #[cfg(target_os = "linux")]
    let mut opener = std::process::Command::new("xdg-open");
    #[cfg(target_os = "windows")]
    let mut opener = {
        use std::os::windows::process::CommandExt;
        let mut command = std::process::Command::new("rundll32.exe");
        command
            .arg("url.dll,FileProtocolHandler")
            .creation_flags(0x08000000);
        command
    };

    tauri::async_runtime::spawn_blocking(move || {
        opener
            .arg(url)
            .status()
            .is_ok_and(|status| status.success())
    })
    .await
    .unwrap_or(false)
}

#[derive(Default)]
struct RevisionEvents {
    line: Vec<u8>,
    revision_event: bool,
    revision: Option<u32>,
}

impl RevisionEvents {
    fn read(
        &mut self,
        chunk: &[u8],
        mut notify: impl FnMut(u32) -> bool,
    ) -> Result<(), &'static str> {
        for &byte in chunk {
            if byte != b'\n' {
                if self.line.len() >= 256 {
                    return Err(RESPONSE_ERROR);
                }
                self.line.push(byte);
                continue;
            }
            let line = self.line.strip_suffix(b"\r").unwrap_or(&self.line);
            if line.is_empty() {
                if self.revision_event
                    && self
                        .revision
                        .take()
                        .is_some_and(|revision| !notify(revision))
                {
                    return Err(CONNECTION_ERROR);
                }
                self.revision_event = false;
                self.revision = None;
            } else if line.starts_with(b"event:") {
                self.revision_event = line == b"event: revision";
            } else if let Some(data) = line.strip_prefix(b"data: ") {
                self.revision = std::str::from_utf8(data)
                    .ok()
                    .and_then(|value| value.parse().ok());
            }
            self.line.clear();
        }
        Ok(())
    }
}

async fn stream_product_events(
    sessions: &ServerSessions,
    mut url: Url,
    channel: &Channel<Option<u32>>,
) -> Result<(), &'static str> {
    let origin = url.origin().ascii_serialization();
    let cookie = {
        let mut state = sessions.state.lock().await;
        sessions
            .cookie(&mut state, &origin)
            .await?
            .ok_or(CONNECTION_ERROR)?
    };
    url.set_path(EVENTS_PATH);
    let client = https_client()
        .read_timeout(Duration::from_secs(40))
        .build()
        .map_err(|_| CONNECTION_ERROR)?;
    let mut response = client
        .get(url)
        .header(ORIGIN, &origin)
        .header(ACCEPT, "text/event-stream")
        .header(CACHE_CONTROL, "no-store")
        .header(COOKIE, &cookie)
        .send()
        .await
        .map_err(|_| CONNECTION_ERROR)?;
    sessions.keep_renewed(&origin, &cookie, &response).await;
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    if response.status() != StatusCode::OK
        || !content_type.is_some_and(|value| value.split(';').next() == Some("text/event-stream"))
    {
        return Err(RESPONSE_ERROR);
    }

    let mut events = RevisionEvents::default();
    while let Some(chunk) = response.chunk().await.map_err(|_| CONNECTION_ERROR)? {
        events.read(&chunk, |revision| channel.send(Some(revision)).is_ok())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn start_product_events(
    app: AppHandle,
    origin: String,
    channel: Channel<Option<u32>>,
) -> Result<u32, String> {
    let url = server_origin(&origin)?;
    let sessions = app.state::<ServerSessions>();
    let mut stream = sessions.event_stream.lock().await;
    if let Some((_, task)) = stream.take() {
        task.abort();
    }
    let id = channel.id();
    let app = app.clone();
    let task = tauri::async_runtime::spawn(async move {
        let _ = stream_product_events(&app.state::<ServerSessions>(), url, &channel).await;
        let _ = channel.send(None);
    });
    *stream = Some((id, task));
    Ok(id)
}

#[tauri::command]
pub async fn stop_product_events(app: AppHandle, subscription: u32) {
    let sessions = app.state::<ServerSessions>();
    let mut stream = sessions.event_stream.lock().await;
    if stream.as_ref().is_some_and(|(id, _)| *id == subscription) {
        if let Some((_, task)) = stream.take() {
            task.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_access_key_routes() {
        let origin = server_origin("https://feito.example").unwrap();
        let key = format!("{MCP_KEYS_PATH}/019c82aa-0000-7000-8000-000000000001");
        for (method, path, allowed) in [
            (Method::GET, MCP_KEYS_PATH, true),
            (Method::POST, MCP_KEYS_PATH, true),
            (Method::DELETE, key.as_str(), true),
            (Method::DELETE, MCP_KEYS_PATH, false),
            (Method::GET, key.as_str(), false),
            (Method::DELETE, "/api/v1/mcp-keys/current", false),
            (Method::GET, "/api/v1/mcp-keys?all=1", false),
        ] {
            assert_eq!(
                request_url(origin.clone(), &method, path).is_ok(),
                allowed,
                "{method} {path}"
            );
        }
    }

    #[test]
    fn limits_administration_and_storage_routes() {
        let origin = server_origin("https://feito.example").unwrap();
        let id = "019c82aa-0000-7000-8000-000000000001";
        for (method, path, allowed) in [
            (Method::GET, "admin/overview".to_owned(), true),
            (Method::GET, "admin/installation".to_owned(), true),
            (Method::POST, "admin/unlock".to_owned(), true),
            (Method::POST, "admin/events".to_owned(), true),
            (Method::GET, format!("admin/accounts/{id}"), true),
            (Method::PATCH, format!("admin/accounts/{id}"), true),
            (Method::DELETE, format!("admin/accounts/{id}"), true),
            (
                Method::GET,
                format!("admin/accounts/{id}/events?page=2"),
                true,
            ),
            (
                Method::POST,
                format!("admin/accounts/{id}/password-link"),
                true,
            ),
            (Method::POST, format!("admin/accounts/{id}/sign-out"), true),
            (Method::POST, "admin/groups".to_owned(), true),
            (Method::PATCH, format!("admin/groups/{id}"), true),
            (Method::POST, format!("admin/invites/{id}/renew"), true),
            (Method::DELETE, format!("admin/invites/{id}"), true),
            (Method::DELETE, "auth/password-notice".to_owned(), true),
            (Method::GET, "storage".to_owned(), true),
            (
                Method::GET,
                "storage/removal?olderThanDays=90".to_owned(),
                true,
            ),
            (Method::POST, "storage/removal".to_owned(), true),
            (Method::PUT, "storage/retention".to_owned(), true),
            (Method::GET, "admin/accounts/current".to_owned(), false),
            (Method::PUT, format!("admin/accounts/{id}"), false),
            (
                Method::GET,
                format!("admin/accounts/{id}/events?page=x"),
                false,
            ),
            (Method::GET, "admin/overview?all=1".to_owned(), false),
            (Method::GET, "admin/other".to_owned(), false),
            (Method::GET, "storages".to_owned(), false),
            (Method::GET, "auth/password-notice".to_owned(), false),
        ] {
            let path = format!("/api/v1/{path}");
            assert_eq!(
                request_url(origin.clone(), &method, &path).is_ok(),
                allowed,
                "{method} {path}"
            );
        }
    }

    #[test]
    fn dev_sessions_reopen_and_sign_out_without_the_system_vault() {
        let dir = tempfile::tempdir().unwrap();
        let origin = "https://feito.example.com";
        let open_sessions = || ServerSessions::new(WorkspaceStore::new_dev(dir.path().into()));

        tauri::async_runtime::block_on(async {
            {
                let sessions = open_sessions();
                let mut state = sessions.state.lock().await;
                assert!(sessions.cookie(&mut state, origin).await.unwrap().is_none());
                sessions
                    .update_cookie(
                        &mut state,
                        origin.into(),
                        Some(Zeroizing::new(b"test-token".to_vec())),
                    )
                    .await
                    .unwrap();
            }
            {
                let sessions = open_sessions();
                let mut state = sessions.state.lock().await;
                assert_eq!(
                    sessions.cookie(&mut state, origin).await.unwrap(),
                    Some(cookie_header(b"test-token").unwrap())
                );
                sessions
                    .update_cookie(&mut state, origin.into(), None)
                    .await
                    .unwrap();
            }
            let sessions = open_sessions();
            let mut state = sessions.state.lock().await;
            assert!(sessions.cookie(&mut state, origin).await.unwrap().is_none());
        });
    }

    #[test]
    fn keeps_a_renewed_cookie_only_while_its_session_is_still_current() {
        let dir = tempfile::tempdir().unwrap();
        let origin = "https://feito.example.com";
        let reply = |status: u16, token: &str| {
            reqwest::Response::from(
                tauri::http::Response::builder()
                    .status(status)
                    .header(
                        SET_COOKIE,
                        format!("{SESSION_COOKIE}={token}; Secure; HttpOnly; Path=/"),
                    )
                    .body(Vec::<u8>::new())
                    .unwrap(),
            )
        };
        let header = |token: &str| cookie_header(token.as_bytes()).unwrap();

        tauri::async_runtime::block_on(async {
            let sessions = ServerSessions::new(WorkspaceStore::new_dev(dir.path().into()));
            let write = async |value: Option<&str>| {
                let value = value.map(|token| Zeroizing::new(token.as_bytes().to_vec()));
                let mut state = sessions.state.lock().await;
                sessions
                    .update_cookie(&mut state, origin.into(), value)
                    .await
                    .unwrap();
            };
            let current = async || {
                let mut state = sessions.state.lock().await;
                sessions.cookie(&mut state, origin).await.unwrap()
            };

            write(Some("first")).await;
            sessions
                .keep_renewed(origin, &header("first"), &reply(401, "refused"))
                .await;
            assert_eq!(current().await, Some(header("first")));
            sessions
                .keep_renewed(origin, &header("first"), &reply(200, "second"))
                .await;
            assert_eq!(current().await, Some(header("second")));

            // Late replies to an older cookie, or after a sign-out, change nothing.
            sessions
                .keep_renewed(origin, &header("first"), &reply(200, "late"))
                .await;
            assert_eq!(current().await, Some(header("second")));
            write(None).await;
            sessions
                .keep_renewed(origin, &header("second"), &reply(200, "late"))
                .await;
            assert_eq!(current().await, None);
        });
    }

    #[test]
    fn reads_revision_events_across_chunks_and_keeps_heartbeats_out_of_ipc() {
        let mut events = RevisionEvents::default();
        let mut revisions = Vec::new();
        for chunk in [
            &b"event: revis"[..],
            &b"ion\r\ndata: 1"[..],
            &b"23\r\n\r\n: keepalive\n\nevent: other\ndata: 456\n\n"[..],
            &b"event: revision\ndata: 124\n\n"[..],
        ] {
            events
                .read(chunk, |revision| {
                    revisions.push(revision);
                    true
                })
                .unwrap();
        }
        assert_eq!(revisions, vec![123, 124]);
        assert!(events.read(&[b'x'; 257], |_| true).is_err());
    }

    #[test]
    fn retains_only_the_secure_feito_session_cookie() {
        let mut headers = HeaderMap::new();
        headers.append(
            SET_COOKIE,
            HeaderValue::from_static("unsafe=other; Secure; HttpOnly; Path=/"),
        );
        assert!(received_session(&headers).is_err());
        headers.append(
            SET_COOKIE,
            HeaderValue::from_static("__Secure-feito.session_token=abc%2F.def; Max-Age=604800; Secure; HttpOnly; Path=/; SameSite=Lax"),
        );
        let secret = received_session(&headers).unwrap();
        let header = cookie_header(&secret).unwrap();
        assert_eq!(header, "__Secure-feito.session_token=abc%2F.def");
        assert!(header.is_sensitive());
        assert!(cookie_header(b"abc; injected=bad").is_err());

        let mut unsafe_header = HeaderMap::new();
        unsafe_header.insert(
            SET_COOKIE,
            HeaderValue::from_static("__Secure-feito.session_token=abc; HttpOnly; Path=/"),
        );
        assert!(received_session(&unsafe_header).is_err());
    }

    #[test]
    fn accepts_attachment_routes_and_forwards_only_upload_headers() {
        let origin = server_origin("https://feito.example.com").unwrap();
        let id = "0197a000-0000-7000-8000-000000000001";
        let list = format!("/api/v1/tasks/{id}/attachments");
        let item = format!("/api/v1/attachments/{id}");
        assert!(request_url(origin.clone(), &Method::GET, &list).is_ok());
        assert!(request_url(origin.clone(), &Method::DELETE, &item).is_ok());
        let thumbnail = format!("{item}/thumbnail");
        assert!(request_url(origin.clone(), &Method::PUT, &thumbnail).is_ok());
        for (method, path) in [
            (Method::POST, list.clone()),
            (Method::GET, item.clone()),
            (Method::PUT, item.clone()),
            (Method::GET, thumbnail),
            (Method::GET, format!("{item}/content")),
            (Method::GET, "/api/v1/tasks/../attachments".into()),
            (Method::GET, format!("{list}?all=1")),
        ] {
            assert!(
                request_url(origin.clone(), &method, &path).is_err(),
                "{path}"
            );
        }

        let mut ipc = HeaderMap::new();
        for (name, value) in [
            ("x-origin", "https://feito.example.com"),
            ("x-task-id", id),
            ("x-attachment-id", id),
            ("x-file-name", "or%C3%A7amento.pdf"),
            ("x-content-type", "application/pdf"),
            ("cookie", "other=1"),
        ] {
            ipc.insert(name, HeaderValue::from_static(value));
        }
        let upload = attachment_upload(&ipc).unwrap();
        assert_eq!(upload.path, list);
        assert_eq!(upload.headers.len(), 3);
        assert_eq!(upload.headers["x-file-name"], "or%C3%A7amento.pdf");
        assert_eq!(upload.headers[CONTENT_TYPE], "application/pdf");
        ipc.insert("x-task-id", HeaderValue::from_static("../me"));
        assert!(attachment_upload(&ipc).is_err());

        let fallback = InvokeBody::Json(json!([0, 255, 10]));
        assert_eq!(raw_body(&fallback), Some(vec![0, 255, 10]));
        assert!(raw_body(&InvokeBody::Json(json!({ "a": 1 }))).is_none());
    }

    #[test]
    fn only_accepts_https_origins() {
        assert_eq!(
            server_origin("https://feito.example.com:8443/")
                .unwrap()
                .origin()
                .ascii_serialization(),
            "https://feito.example.com:8443"
        );
        for origin in [
            "http://feito.example.com",
            "https://user@feito.example.com",
            "https://@feito.example.com",
            "https://feito.example.com/?a=b",
            "https://feito.example.com/path/..",
            "https://feito.example.com/#",
            "https://feito.example.com\\",
        ] {
            assert!(server_origin(origin).is_err(), "{origin}");
        }
    }

    #[test]
    fn restricts_routes_methods_and_authority() {
        let origin = server_origin("https://feito.example.com").unwrap();
        let sync = request_url(
            origin.clone(),
            &Method::GET,
            "/api/v1/desktop-sync?cursor=42",
        )
        .unwrap();
        assert_eq!(
            sync.as_str(),
            "https://feito.example.com/api/v1/desktop-sync?cursor=42"
        );
        assert!(request_url(origin.clone(), &Method::POST, SYNC_PATH).is_ok());
        assert!(request_url(origin.clone(), &Method::POST, LOGIN_PATH).is_ok());
        assert_eq!(
            request_url(origin.clone(), &Method::GET, HEALTH_PATH)
                .unwrap()
                .as_str(),
            "https://feito.example.com/api/health/live"
        );
        for (method, path) in [
            (Method::POST, HEALTH_PATH),
            (Method::GET, "/api/health/live?check=1"),
            (Method::GET, "/api/health"),
            (Method::POST, SESSION_PATH),
            (Method::GET, LOGIN_PATH),
            (Method::DELETE, SYNC_PATH),
            (Method::GET, "/api/v1/tasks"),
            (Method::GET, "//other.example.com/api/v1/desktop-sync"),
            (Method::GET, "/api/v1/desktop-sync/../export"),
            (Method::GET, "/api/v1/desktop-sync?cursor=1#other"),
        ] {
            assert!(
                request_url(origin.clone(), &method, path).is_err(),
                "{path}"
            );
        }
    }

    #[test]
    fn allows_only_the_project_share_methods_and_path() {
        let origin = server_origin("https://feito.example.com").unwrap();
        let path = "/api/v1/projects/4aa87f4d-8772-4020-9f71-f2abd870d560/share";
        for method in [Method::GET, Method::PUT, Method::DELETE] {
            let url = request_url(origin.clone(), &method, path).unwrap();
            assert_eq!(url.path(), path);
        }
        assert!(request_url(origin.clone(), &Method::POST, path).is_err());
        for path in [
            "/api/v1/projects/../share",
            "/api/v1/projects/%2e%2e/share",
            "/api/v1/projects/4aa87f4d-8772-4020-9f71-f2abd870d560",
            "/api/v1/projects/4aa87f4d-8772-4020-9f71-f2abd870d560/share?unexpected=1",
        ] {
            assert!(request_url(origin.clone(), &Method::GET, path).is_err());
        }
    }

    #[test]
    fn allows_only_import_routes_with_their_methods_and_headers() {
        let origin = server_origin("https://feito.example.com").unwrap();
        let id = "4aa87f4d-8772-4020-9f71-f2abd870d560";
        let operation = format!("/api/v1/import/operations/{id}");
        for (method, path) in [
            (Method::POST, "/api/v1/import/preview"),
            (Method::POST, "/api/v1/import/confirm"),
            (Method::POST, "/api/v1/import/sources/todoist/preview"),
            (Method::POST, "/api/v1/import/sources/todoist/confirm"),
            (Method::GET, operation.as_str()),
        ] {
            let url = request_url(origin.clone(), &method, path).unwrap();
            assert_eq!(url.path(), path);
            let other = if method == Method::GET {
                Method::POST
            } else {
                Method::GET
            };
            assert!(request_url(origin.clone(), &other, path).is_err(), "{path}");
        }
        for path in [
            "/api/v1/import/sources/../confirm",
            "/api/v1/import/sources/%2e%2e/confirm",
            "/api/v1/import/sources/todoist/confirm/extra",
            "/api/v1/import/confirm?unexpected=1",
            "/api/v1/import/other",
        ] {
            assert!(
                request_url(origin.clone(), &Method::POST, path).is_err(),
                "{path}"
            );
        }

        let upload = |operation_id: &str, token: Option<&str>| ImportUpload {
            operation_id: operation_id.into(),
            preview_token: token.map(Into::into),
            restore: None,
        };
        let headers = import_headers(&upload(id, Some("signed.token"))).unwrap();
        assert_eq!(headers["x-operation-id"], id);
        assert_eq!(headers["x-preview-token"], "signed.token");
        assert!(!headers.contains_key("x-restore-mode"));
        let restore: ImportUpload = serde_json::from_value(json!({
            "operationId": id, "previewToken": "signed.token",
            "restore": { "mode": "merge", "preferences": "current" },
        }))
        .unwrap();
        let headers = import_headers(&restore).unwrap();
        assert_eq!(headers["x-restore-mode"], "merge");
        assert_eq!(headers["x-restore-preferences"], "current");
        assert!(serde_json::from_value::<ImportUpload>(json!({
            "operationId": id, "restore": { "mode": "both", "preferences": "current" },
        }))
        .is_err());
        assert!(import_headers(&upload("other", None)).is_err());
        assert!(import_headers(&upload(id, Some("a\r\nCookie: b"))).is_err());
    }

    #[test]
    fn opens_only_public_project_urls_over_https() {
        let token = "4aa87f4d-8772-4020-9f71-f2abd870d560";
        assert_eq!(
            public_project_url("https://feito.example.com:8443", token)
                .unwrap()
                .as_str(),
            "https://feito.example.com:8443/shared/4aa87f4d-8772-4020-9f71-f2abd870d560"
        );
        assert!(public_project_url("http://feito.example.com", token).is_err());
        assert!(public_project_url("https://feito.example.com", "../settings").is_err());
    }
}
