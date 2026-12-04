use std::{
    fs,
    io::{ErrorKind, Write},
    path::Path,
};

use percent_encoding::percent_decode_str;
use tauri::{ipc::Request, AppHandle, Manager};

use crate::server::raw_body;

pub const DOWNLOAD_ERROR: &str = "Não foi possível salvar o arquivo em Downloads.";

/// Project names reach this point, so the result must be one valid file name on every platform.
pub fn file_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| {
            if c.is_control() || "\\/:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let (stem, extension) = match cleaned.rsplit_once('.') {
        Some((stem, extension)) if extension.len() <= 8 => (stem, extension),
        _ => (cleaned, "txt"),
    };
    // Leaves room for the counter within the usual 255-byte limit.
    let mut end = stem.len().min(200);
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    let stem = stem[..end].trim_end();
    let device = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(device.as_str(), "" | "CON" | "PRN" | "AUX" | "NUL")
        || (device.len() == 4
            && (device.starts_with("COM") || device.starts_with("LPT"))
            && device.ends_with(|c: char| c.is_ascii_digit()));
    format!("{}{stem}.{extension}", if reserved { "_" } else { "" })
}

/// Writes next to existing files, never over them, and returns the name used.
pub fn save<E: From<&'static str>>(
    directory: &Path,
    name: &str,
    write: impl FnOnce(&mut fs::File) -> Result<(), E>,
) -> Result<String, E> {
    let name = file_name(name);
    let (stem, extension) = name.rsplit_once('.').ok_or(DOWNLOAD_ERROR)?;
    for copy in 0..1000 {
        let candidate = if copy == 0 {
            name.clone()
        } else {
            format!("{stem} ({copy}).{extension}")
        };
        let path = directory.join(&candidate);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = match options.open(&path) {
            Ok(file) => file,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return Err(DOWNLOAD_ERROR.into()),
        };
        let written =
            write(&mut file).and_then(|()| file.sync_all().map_err(|_| DOWNLOAD_ERROR.into()));
        if let Err(error) = written {
            drop(file);
            // A partial backup must not look like a complete one.
            let _ = fs::remove_file(&path);
            return Err(error);
        }
        return Ok(candidate);
    }
    Err(DOWNLOAD_ERROR.into())
}

#[tauri::command]
pub async fn save_download(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|name| name.to_str().ok())
        .and_then(|name| percent_decode_str(name).decode_utf8().ok())
        .ok_or(DOWNLOAD_ERROR)?
        .into_owned();
    let contents = raw_body(request.body()).ok_or(DOWNLOAD_ERROR)?;
    let directory = app.path().download_dir().map_err(|_| DOWNLOAD_ERROR)?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&directory).map_err(|_| DOWNLOAD_ERROR)?;
        save(&directory, &name, |file| {
            file.write_all(&contents).map_err(|_| DOWNLOAD_ERROR)
        })
    })
    .await
    .map_err(|_| DOWNLOAD_ERROR)?
    .map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_exports_inside_the_directory_with_portable_names() {
        for (input, expected) in [
            ("Casa nova.csv", "Casa nova.csv"),
            ("../../.ssh/config.json", "_.._.ssh_config.json"),
            ("a:b|c.csv", "a_b_c.csv"),
            ("con.csv", "_con.csv"),
            ("CON.backup.csv", "_CON.backup.csv"),
            (".csv", "csv.txt"),
            ("", "_.txt"),
        ] {
            assert_eq!(file_name(input), expected, "{input}");
        }
        assert!(file_name(&format!("{}.csv", "ç".repeat(400))).len() <= 210);
    }

    #[test]
    fn saves_a_numbered_copy_without_replacing_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let save = |directory: &Path, contents: &[u8]| {
            save(directory, "dados.json", |file| {
                file.write_all(contents).map_err(|_| DOWNLOAD_ERROR)
            })
        };
        assert_eq!(save(dir.path(), b"1").unwrap(), "dados.json");
        assert_eq!(save(dir.path(), b"2").unwrap(), "dados (1).json");
        assert_eq!(fs::read(dir.path().join("dados.json")).unwrap(), b"1");
        assert_eq!(fs::read(dir.path().join("dados (1).json")).unwrap(), b"2");
        assert!(save(&dir.path().join("ausente"), b"3").is_err());
    }

    #[test]
    fn leaves_nothing_behind_when_the_contents_fail() {
        let dir = tempfile::tempdir().unwrap();
        let failed = save(dir.path(), "dados.zip", |file| {
            file.write_all(b"parte").unwrap();
            Err("falhou")
        });
        assert_eq!(failed, Err("falhou"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
