//! Connects Claude to Feito when the user asks for it, so they do not have to edit its files.

use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use tokio::{process::Command, time::timeout};

use crate::mcp::mcp_command;

const SERVER: &str = "feito";
const CONNECT_ERROR: &str = "Não foi possível alterar a configuração do Claude.";
const CONFIG_ERROR: &str =
    "O arquivo de configuração do Claude tem um erro e não foi alterado. Corrija-o e tente de novo.";
const CLI_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Client {
    ClaudeDesktop,
    ClaudeCode,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ClientState {
    Missing,
    Disconnected,
    Connected,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clients {
    claude_desktop: ClientState,
    claude_code: ClientState,
}

fn entry(command: &str) -> Value {
    json!({ "command": command, "args": ["--mcp"] })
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

/// An entry left by a Feito installed somewhere else does not count: connecting replaces it.
fn is_connected(config: &Path, command: &str) -> bool {
    read_config(config).is_ok_and(|config| {
        config
            .get("mcpServers")
            .and_then(|servers| servers.get(SERVER))
            .is_some_and(|server| {
                server["command"] == command && server["args"] == json!(["--mcp"])
            })
    })
}

fn state(available: bool, config: &Path, command: &str) -> ClientState {
    if !available {
        ClientState::Missing
    } else if is_connected(config, command) {
        ClientState::Connected
    } else {
        ClientState::Disconnected
    }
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
fn edit_desktop_config(directory: &Path, command: Option<&str>) -> Result<(), &'static str> {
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
    match command {
        Some(command) => {
            servers.insert(SERVER.into(), entry(command));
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
fn code_executable(home: &Path) -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["claude.exe", "claude.cmd"]
    } else {
        &["claude"]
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
    command: Option<&str>,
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
    let Some(command) = command else {
        return Ok(());
    };
    let add = [
        "mcp", "add", "--scope", "user", SERVER, "--", command, "--mcp",
    ];
    if run_code(executable, home, &add).await && is_connected(&config, command) {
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
    })
}

#[tauri::command]
pub async fn set_mcp_client(client: Client, connected: bool) -> Result<(), String> {
    let command = mcp_command()?;
    let command = connected.then_some(command.as_str());
    match client {
        Client::ClaudeDesktop => {
            edit_desktop_config(&desktop_directory().ok_or(CONNECT_ERROR)?, command)?
        }
        Client::ClaudeCode => {
            let home = dirs::home_dir().ok_or(CONNECT_ERROR)?;
            let executable = code_executable(&home).ok_or(CONNECT_ERROR)?;
            edit_code_config(&executable, &home, command).await?
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const COMMAND: &str = "/Applications/My Apps/Feito.app/Contents/MacOS/feito-desktop";

    #[test]
    fn edits_only_its_entry_in_claude_desktop() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("claude_desktop_config.json");
        edit_desktop_config(directory.path(), Some(COMMAND)).unwrap();
        assert!(is_connected(&path, COMMAND));

        let original = r#"{"preferences":{"theme":"dark"},"mcpServers":{"other":{"command":"x"},"feito":{"command":"/old"}}}"#;
        fs::write(&path, original).unwrap();
        assert_eq!(state(true, &path, COMMAND), ClientState::Disconnected);
        edit_desktop_config(directory.path(), Some(COMMAND)).unwrap();
        assert_eq!(state(true, &path, COMMAND), ClientState::Connected);
        let backup = directory
            .path()
            .join("claude_desktop_config.feito-backup.json");
        assert_eq!(fs::read_to_string(backup).unwrap(), original);

        edit_desktop_config(directory.path(), None).unwrap();
        assert_eq!(
            Value::Object(read_config(&path).unwrap()),
            json!({ "preferences": { "theme": "dark" }, "mcpServers": { "other": { "command": "x" } } })
        );

        for broken in ["{ \"mcpServers\": ", "[]", r#"{"mcpServers":[]}"#] {
            fs::write(&path, broken).unwrap();
            assert_eq!(
                edit_desktop_config(directory.path(), Some(COMMAND)),
                Err(CONFIG_ERROR)
            );
            assert_eq!(fs::read_to_string(&path).unwrap(), broken);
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
            edit_code_config(&executable, home, Some(COMMAND))
                .await
                .unwrap();
            assert!(is_connected(&home.join(".claude.json"), COMMAND));
            edit_code_config(&executable, home, None).await.unwrap();
            assert!(!is_connected(&home.join(".claude.json"), COMMAND));

            fs::write(&executable, "#!/bin/sh\nexit 1\n").unwrap();
            assert_eq!(
                edit_code_config(&executable, home, Some(COMMAND)).await,
                Err(CONNECT_ERROR)
            );
        });
        assert_eq!(
            fs::read_to_string(home.join("calls")).unwrap(),
            format!(
                "mcp|remove|--scope|user|feito|\nmcp|add|--scope|user|feito|--|{COMMAND}|--mcp|\nmcp|remove|--scope|user|feito|\n"
            )
        );
    }
}
