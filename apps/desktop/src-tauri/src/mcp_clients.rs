//! Connects assistants to Feito when the user asks for it.

use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tokio::{process::Command, time::timeout};
use toml_edit::{value, Array, DocumentMut, Item, Table};

use crate::{
    mcp::{mcp_command, revoke_key, KEY_VARIABLE},
    server::server_origin,
};

const SERVER: &str = "feito";
const CONNECT_ERROR: &str = "Não foi possível alterar a configuração do Claude.";
const CONFIG_ERROR: &str =
    "O arquivo de configuração do Claude tem um erro e não foi alterado. Corrija-o e tente de novo.";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);
const CODEX_CONNECT_ERROR: &str = "Não foi possível alterar a configuração do Codex.";
const CODEX_CONFIG_ERROR: &str =
    "O arquivo de configuração do Codex tem um erro e não foi alterado. Corrija-o e tente de novo.";
static CODEX_CONFIG_WRITE: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Client {
    ClaudeDesktop,
    ClaudeCode,
    Codex,
}

/// The open app, or a Feito server with the access key created for this client.
#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Connection {
    App,
    Server { origin: String, key: String },
}

/// The key never goes back to the WebView.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum ClientState {
    Missing,
    Disconnected,
    App,
    Server { origin: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clients {
    claude_desktop: ClientState,
    claude_code: ClientState,
    codex: ClientState,
}

fn entry(command: &str, connection: &Connection) -> Value {
    match connection {
        Connection::App => json!({ "command": command, "args": ["--mcp"] }),
        Connection::Server { origin, key } => json!({
            "command": command, "args": ["--mcp", origin], "env": { KEY_VARIABLE: key },
        }),
    }
}

/// The connection is written to files and command lines of another app.
fn is_valid(connection: &Connection) -> bool {
    match connection {
        Connection::App => true,
        Connection::Server { origin, key } => {
            server_origin(origin).is_ok()
                && key.strip_prefix("feito_mcp_").is_some_and(|secret| {
                    secret.len() == 43
                        && secret
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
                })
        }
    }
}

/// A missing or empty file has no settings. Any other content must be a JSON object.
fn read_config(path: &Path) -> Result<Map<String, Value>, &'static str> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(_) => return Err(CONNECT_ERROR),
    };
    if text.trim().is_empty() {
        return Ok(Map::new());
    }
    serde_json::from_str(&text).map_err(|_| CONFIG_ERROR)
}

/// Feito's entry in the client, with the command it runs.
fn saved(config: &Path) -> Option<(String, Connection)> {
    let config = read_config(config).ok()?;
    let server = config.get("mcpServers")?.get(SERVER)?;
    let arguments: Vec<&str> = server["args"]
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let connection = match arguments[..] {
        ["--mcp"] => Connection::App,
        ["--mcp", origin] => Connection::Server {
            origin: origin.into(),
            key: server["env"][KEY_VARIABLE].as_str()?.into(),
        },
        _ => return None,
    };
    Some((server["command"].as_str()?.into(), connection)).filter(|(_, saved)| is_valid(saved))
}

/// An entry left by a Feito installed somewhere else does not count: connecting replaces it.
fn state(available: bool, config: &Path, command: &str) -> ClientState {
    if !available {
        return ClientState::Missing;
    }
    match saved(config) {
        Some((saved, connection)) if saved == command => match connection {
            Connection::App => ClientState::App,
            Connection::Server { origin, .. } => ClientState::Server { origin },
        },
        _ => ClientState::Disconnected,
    }
}

fn codex_config(home: &Path) -> PathBuf {
    let directory = env::var_os("CODEX_HOME")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".codex"));
    directory.join("config.toml")
}

fn read_codex_config(path: &Path) -> Result<DocumentMut, &'static str> {
    match fs::read_to_string(path) {
        Ok(text) => text.parse().map_err(|_| CODEX_CONFIG_ERROR),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(DocumentMut::new()),
        Err(_) => Err(CODEX_CONNECT_ERROR),
    }
}

fn codex_connection(config: &DocumentMut, command: &str) -> Option<Connection> {
    let server = config.get("mcp_servers")?.get(SERVER)?;
    if let Some(url) = server.get("url").and_then(Item::as_str) {
        let origin = url.strip_suffix("/api/mcp")?.to_owned();
        let key = server
            .get("http_headers")?
            .get("Authorization")?
            .as_str()?
            .strip_prefix("Bearer ")?
            .to_owned();
        let connection = Connection::Server { origin, key };
        return is_valid(&connection).then_some(connection);
    }
    let args = server.get("args")?.as_array()?;
    (server.get("command")?.as_str()? == command
        && args.len() == 1
        && args.get(0)?.as_str()? == "--mcp")
        .then_some(Connection::App)
}

fn codex_state(available: bool, path: &Path, command: &str) -> ClientState {
    if !available {
        return ClientState::Missing;
    }
    match read_codex_config(path)
        .ok()
        .and_then(|config| codex_connection(&config, command))
    {
        Some(Connection::App) => ClientState::App,
        Some(Connection::Server { origin, .. }) => ClientState::Server { origin },
        None => ClientState::Disconnected,
    }
}

/// The Codex app and CLI share this file. Keep comments and settings for other servers.
fn edit_codex_config(
    path: &Path,
    command: &str,
    connection: Option<&Connection>,
) -> Result<Option<Connection>, &'static str> {
    let _guard = CODEX_CONFIG_WRITE.lock().map_err(|_| CODEX_CONNECT_ERROR)?;
    let path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let mut config = read_codex_config(&path)?;
    let previous = codex_connection(&config, command);
    if connection.is_none() && previous.is_none() {
        return Ok(None);
    }
    let servers = config
        .entry("mcp_servers")
        .or_insert_with(|| {
            let mut table = Table::new();
            table.set_implicit(true);
            Item::Table(table)
        })
        .as_table_like_mut()
        .ok_or(CODEX_CONFIG_ERROR)?;
    if let Some(connection) = connection {
        let mut server = Table::new();
        match connection {
            Connection::App => {
                let args: Array = ["--mcp"].into_iter().collect();
                server.insert("command", value(command));
                server.insert("args", value(args));
            }
            Connection::Server { origin, key } => {
                let mut headers = Table::new();
                headers.insert("Authorization", value(format!("Bearer {key}")));
                server.insert("url", value(format!("{origin}/api/mcp")));
                server.insert("http_headers", Item::Table(headers));
            }
        }
        servers.insert(SERVER, Item::Table(server));
    } else {
        servers.remove(SERVER);
    }

    let replace = || -> io::Result<()> {
        let directory = path.parent().ok_or(io::ErrorKind::NotFound)?;
        fs::create_dir_all(directory)?;
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        write!(file, "{config}")?;
        file.as_file().sync_all()?;
        file.persist(&path)?;
        Ok(())
    };
    replace().map_err(|_| CODEX_CONNECT_ERROR)?;
    Ok(previous)
}

fn desktop_directory() -> Option<PathBuf> {
    // The Microsoft Store package keeps its own copy of the roaming folder.
    #[cfg(windows)]
    if let Some(directory) = dirs::data_local_dir()
        .and_then(|local| fs::read_dir(local.join("Packages")).ok())
        .into_iter()
        .flatten()
        .flatten()
        .filter(|package| package.file_name().to_string_lossy().starts_with("Claude_"))
        .map(|package| package.path().join(r"LocalCache\Roaming\Claude"))
        .find(|directory| directory.is_dir())
    {
        return Some(directory);
    }
    Some(dirs::config_dir()?.join("Claude")).filter(|directory| directory.is_dir())
}

/// Changes only Feito's entry, keeps the previous file beside it, and replaces it in one step.
fn edit_desktop_config(
    directory: &Path,
    command: &str,
    connection: Option<&Connection>,
) -> Result<(), &'static str> {
    let path = directory.join("claude_desktop_config.json");
    // A linked settings file stays linked.
    let path = path.canonicalize().unwrap_or(path);
    let directory = path.parent().ok_or(CONNECT_ERROR)?;
    let mut config = read_config(&path)?;
    let servers = config
        .entry("mcpServers")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or(CONFIG_ERROR)?;
    match connection {
        Some(connection) => {
            servers.insert(SERVER.into(), entry(command, connection));
        }
        None => {
            servers.remove(SERVER);
        }
    }

    let replace = || -> io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        serde_json::to_writer_pretty(&mut file, &config)?;
        file.write_all(b"\n")?;
        if path.exists() {
            fs::copy(
                &path,
                directory.join("claude_desktop_config.feito-backup.json"),
            )?;
            file.as_file()
                .set_permissions(fs::metadata(&path)?.permissions())?;
        }
        file.as_file().sync_all()?;
        file.persist(&path)?;
        Ok(())
    };
    replace().map_err(|_| CONNECT_ERROR)
}

/// Apps opened from the desktop do not get the terminal's PATH, so the usual places are checked too.
fn executable(home: &Path, name: &str) -> Option<PathBuf> {
    let names = if cfg!(windows) {
        vec![format!("{name}.exe"), format!("{name}.cmd")]
    } else {
        vec![name.to_owned()]
    };
    let mut directories = vec![home.join(".local/bin"), home.join(".claude/local")];
    if cfg!(windows) {
        directories.extend(dirs::config_dir().map(|roaming| roaming.join("npm")));
    } else {
        directories.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    }
    directories.extend(env::split_paths(&env::var_os("PATH").unwrap_or_default()));
    directories
        .iter()
        .flat_map(|directory| names.iter().map(|name| directory.join(name)))
        .find(|path| path.is_file())
}

fn code_executable(home: &Path) -> Option<PathBuf> {
    executable(home, "claude")
}

/// The Codex app and CLI create their settings folder; the CLI may also be installed without it.
fn codex_available(home: &Path, config: &Path) -> bool {
    config.parent().is_some_and(Path::is_dir) || executable(home, "codex").is_some()
}

async fn run_code(executable: &Path, home: &Path, arguments: &[&str]) -> bool {
    let mut command = Command::new(executable);
    let inherited = env::var_os("PATH").unwrap_or_default();
    // An npm installation also needs to find Node, usually in the same folder.
    let path = executable
        .parent()
        .map(Path::to_path_buf)
        .into_iter()
        .chain(env::split_paths(&inherited));
    if let Ok(path) = env::join_paths(path) {
        command.env("PATH", path);
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
        .args(arguments)
        .current_dir(home)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    matches!(timeout(CLI_TIMEOUT, command.status()).await, Ok(Ok(status)) if status.success())
}

/// Claude Code rewrites its own file while running, so only its command changes it.
async fn edit_code_config(
    executable: &Path,
    home: &Path,
    command: &str,
    connection: Option<&Connection>,
) -> Result<(), &'static str> {
    let config = home.join(".claude.json");
    let exists = || {
        read_config(&config).map(|config| {
            config
                .get("mcpServers")
                .is_some_and(|servers| servers.get(SERVER).is_some())
        })
    };
    if exists()? {
        run_code(
            executable,
            home,
            &["mcp", "remove", "--scope", "user", SERVER],
        )
        .await;
        if exists()? {
            return Err(CONNECT_ERROR);
        }
    }
    let Some(connection) = connection else {
        return Ok(());
    };
    let mut add = vec!["mcp", "add", "--scope", "user", SERVER];
    let variable;
    if let Connection::Server { key, .. } = connection {
        variable = format!("{KEY_VARIABLE}={key}");
        // `-e` takes every value that follows it, so it comes after the name.
        add.extend(["-e", &variable]);
    }
    add.extend(["--", command, "--mcp"]);
    if let Connection::Server { origin, .. } = connection {
        add.push(origin);
    }
    if run_code(executable, home, &add).await
        && saved(&config).is_some_and(|saved| saved == (command.into(), connection.clone()))
    {
        Ok(())
    } else {
        Err(CONNECT_ERROR)
    }
}

#[tauri::command]
pub async fn mcp_clients() -> Result<Clients, String> {
    let command = mcp_command()?;
    let desktop = desktop_directory();
    let home = dirs::home_dir().ok_or(CONNECT_ERROR)?;
    Ok(Clients {
        claude_desktop: state(
            desktop.is_some(),
            &desktop
                .unwrap_or_default()
                .join("claude_desktop_config.json"),
            &command,
        ),
        claude_code: state(
            code_executable(&home).is_some(),
            &home.join(".claude.json"),
            &command,
        ),
        codex: {
            let config = codex_config(&home);
            codex_state(codex_available(&home, &config), &config, &command)
        },
    })
}

#[tauri::command]
pub async fn set_mcp_client(client: Client, connection: Option<Connection>) -> Result<(), String> {
    let command = mcp_command()?;
    let connection = connection.as_ref();
    if !connection.is_none_or(is_valid) {
        return Err(CONNECT_ERROR.into());
    }
    let previous = match client {
        Client::ClaudeDesktop => {
            let directory = desktop_directory().ok_or(CONNECT_ERROR)?;
            let previous = saved(&directory.join("claude_desktop_config.json"));
            edit_desktop_config(&directory, &command, connection)?;
            previous
        }
        Client::ClaudeCode => {
            let home = dirs::home_dir().ok_or(CONNECT_ERROR)?;
            let executable = code_executable(&home).ok_or(CONNECT_ERROR)?;
            let previous = saved(&home.join(".claude.json"));
            edit_code_config(&executable, &home, &command, connection).await?;
            previous
        }
        Client::Codex => {
            let home = dirs::home_dir().ok_or(CODEX_CONNECT_ERROR)?;
            edit_codex_config(&codex_config(&home), &command, connection)?
                .map(|previous| (command, previous))
        }
    };
    if let Some((_, Connection::Server { origin, key })) = previous {
        revoke_key(&origin, &key).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const COMMAND: &str = "/Applications/My Apps/Feito.app/Contents/MacOS/feito-desktop";
    const ORIGIN: &str = "https://feito.example";
    const KEY: &str = "feito_mcp_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO-_";

    fn server() -> Connection {
        Connection::Server {
            origin: ORIGIN.into(),
            key: KEY.into(),
        }
    }

    #[test]
    fn accepts_only_https_servers_and_keys() {
        assert!(is_valid(&server()));
        for (origin, key) in [
            ("http://feito.example", KEY),
            ("--help", KEY),
            (ORIGIN, "feito_mcp_x"),
            (ORIGIN, "other"),
        ] {
            assert!(!is_valid(&Connection::Server {
                origin: origin.into(),
                key: key.into(),
            }));
        }
    }

    #[test]
    fn edits_only_its_entry_in_claude_desktop() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("claude_desktop_config.json");
        edit_desktop_config(directory.path(), COMMAND, Some(&Connection::App)).unwrap();
        assert_eq!(state(true, &path, COMMAND), ClientState::App);

        let original = r#"{"preferences":{"theme":"dark"},"mcpServers":{"other":{"command":"x"},"feito":{"command":"/old"}}}"#;
        fs::write(&path, original).unwrap();
        assert_eq!(state(true, &path, COMMAND), ClientState::Disconnected);
        edit_desktop_config(directory.path(), COMMAND, Some(&server())).unwrap();
        assert_eq!(
            state(true, &path, COMMAND),
            ClientState::Server {
                origin: ORIGIN.into()
            }
        );
        let backup = directory
            .path()
            .join("claude_desktop_config.feito-backup.json");
        assert_eq!(fs::read_to_string(backup).unwrap(), original);

        edit_desktop_config(directory.path(), COMMAND, None).unwrap();
        assert_eq!(
            Value::Object(read_config(&path).unwrap()),
            json!({ "preferences": { "theme": "dark" }, "mcpServers": { "other": { "command": "x" } } })
        );

        for broken in ["{ \"mcpServers\": ", "[]", r#"{"mcpServers":[]}"#] {
            fs::write(&path, broken).unwrap();
            assert_eq!(
                edit_desktop_config(directory.path(), COMMAND, Some(&Connection::App)),
                Err(CONFIG_ERROR)
            );
            assert_eq!(fs::read_to_string(&path).unwrap(), broken);
        }
    }

    #[test]
    fn connects_codex_in_both_modes_and_removes_only_feito() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join(".codex/config.toml");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        assert!(codex_available(directory.path(), &path));
        assert_eq!(codex_state(false, &path, COMMAND), ClientState::Missing);
        assert_eq!(codex_state(true, &path, COMMAND), ClientState::Disconnected);
        assert_eq!(
            edit_codex_config(&path, COMMAND, Some(&Connection::App)),
            Ok(None)
        );
        assert_eq!(codex_state(true, &path, COMMAND), ClientState::App);

        let original =
            "# Preferências\nmodel = \"example\"\n\n[mcp_servers.other]\ncommand = \"other\"\n";
        fs::write(&path, original).unwrap();
        assert_eq!(edit_codex_config(&path, COMMAND, Some(&server())), Ok(None));
        assert_eq!(
            codex_state(true, &path, COMMAND),
            ClientState::Server {
                origin: ORIGIN.into()
            }
        );
        assert_eq!(
            edit_codex_config(&path, COMMAND, Some(&Connection::App)),
            Ok(Some(server()))
        );
        assert_eq!(
            edit_codex_config(&path, COMMAND, None),
            Ok(Some(Connection::App))
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
    }

    #[test]
    fn leaves_invalid_codex_settings_untouched() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("config.toml");
        for invalid in ["[mcp_servers", "mcp_servers = []"] {
            fs::write(&path, invalid).unwrap();
            assert_eq!(
                edit_codex_config(&path, COMMAND, Some(&Connection::App)),
                Err(CODEX_CONFIG_ERROR)
            );
            assert_eq!(fs::read_to_string(&path).unwrap(), invalid);
        }
    }

    #[cfg(unix)]
    #[test]
    fn asks_claude_code_to_change_its_own_settings() {
        use std::os::unix::fs::PermissionsExt;

        let home = tempfile::tempdir().unwrap();
        let home = home.path();
        let bin = home.join(".local/bin");
        fs::create_dir_all(&bin).unwrap();
        let executable = bin.join("claude");
        // Records the arguments and writes what the real command would.
        fs::write(
            &executable,
            r#"#!/bin/sh
printf '%s|' "$@" >> calls; echo >> calls
if [ "$2" = remove ]; then echo '{}' > .claude.json
elif [ "$6" = -e ]; then printf '{"mcpServers":{"feito":{"command":"%s","args":["--mcp","%s"],"env":{"FEITO_MCP_KEY":"%s"}}}}' "$9" "${11}" "${7#*=}" > .claude.json
else printf '{"mcpServers":{"feito":{"type":"stdio","command":"%s","args":["--mcp"],"env":{}}}}' "$7" > .claude.json
fi
"#,
        )
        .unwrap();
        fs::set_permissions(&executable, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(code_executable(home), Some(executable.clone()));
        fs::write(
            home.join(".claude.json"),
            r#"{"mcpServers":{"feito":{"command":"/old"}}}"#,
        )
        .unwrap();

        tauri::async_runtime::block_on(async {
            let config = home.join(".claude.json");
            for connection in [Connection::App, server()] {
                edit_code_config(&executable, home, COMMAND, Some(&connection))
                    .await
                    .unwrap();
                assert_eq!(saved(&config), Some((COMMAND.into(), connection)));
            }
            edit_code_config(&executable, home, COMMAND, None)
                .await
                .unwrap();
            assert_eq!(saved(&config), None);

            fs::write(&executable, "#!/bin/sh\nexit 1\n").unwrap();
            assert_eq!(
                edit_code_config(&executable, home, COMMAND, Some(&Connection::App)).await,
                Err(CONNECT_ERROR)
            );
        });
        assert_eq!(
            fs::read_to_string(home.join("calls")).unwrap(),
            format!(
                "mcp|remove|--scope|user|feito|\nmcp|add|--scope|user|feito|--|{COMMAND}|--mcp|\n\
                 mcp|remove|--scope|user|feito|\nmcp|add|--scope|user|feito|-e|FEITO_MCP_KEY={KEY}|--|{COMMAND}|--mcp|{ORIGIN}|\n\
                 mcp|remove|--scope|user|feito|\n"
            )
        );
    }
}
