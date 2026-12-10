# Feito for desktop

**English** | [Português (Brasil)](README.pt-br.md)

Feito desktop uses the same interface as the website in a native window. It works without a server, with tasks stored on this computer, or syncs with a [Feito web installation](../web/README.md).

## Install

Download the installer for your platform from the [releases page](https://github.com/danilo-alm/feito/releases/latest):

| System | File |
| --- | --- |
| macOS (Intel or Apple Silicon) | `.dmg` for your architecture |
| Windows x64 | `.msi` or `-setup.exe` |
| Windows ARM64 | `-setup.exe` |
| Linux x64 or ARM64 | `.deb`, `.rpm`, or AppImage |

The installers are not yet signed for distribution:

- **macOS**: the system blocks the app on first launch. Open **System Settings → Privacy & Security** and click **Open Anyway**. If macOS says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/Feito.app`.
- **Windows**: in the SmartScreen warning, click **More info → Run anyway**.
- **Linux**: the app stores its encryption key in the desktop session's Secret Service, such as GNOME Keyring or KWallet.

### Updates

The app checks GitHub for a newer release shortly after opening and then every hour. When one exists, a **New version available** button appears in the corner of the window, and **Settings → General → Updates** shows it too, with **Check for updates** for an immediate check. **Update and restart** downloads the package for your installation type, verifies its signature, installs it, and reopens Feito. Changes already saved on this computer, including the sync queue, are kept. On Linux, `.deb` and `.rpm` installations ask for the administrator password.

In a server workspace, update the Feito installation first: the app offers the update only when the server already runs the same minor version or a newer one. A local workspace does not depend on a server.

## Usage

The interface initially uses your system language when Feito supports it, or English otherwise. On first launch, choose the language, time zone, and time format. When you finish setup in an empty workspace, Feito adds sample tasks and a project in the language and time zone you chose. The labels below include the Brazilian Portuguese equivalents.

Task descriptions support Markdown, including headings, lists, links, code, and tables. Click a formatted description to edit it. Formatting reappears when you leave the field. In the detail view, the field is saved when it loses focus; when creating a task or editing inline, submit the form. The same format works on the web and in local workspaces without a connection.

- The Pomodoro timer appears in the macOS menu bar or the GNOME top bar during active focus sessions, including breaks. On macOS, left-click to pause or resume and right-click to open the next phase paused. GNOME displays the timer through AppIndicator support and uses the panel's own styling. In **Settings → Misc**, turn on **Always show Pomodoro in the system bar** to show the next session’s focus duration between sessions. The timer uses the last focus duration set on this device, or 25 minutes by default. This setting applies to this device.
- Open the app to start in the **Only on this computer** (Somente neste computador) workspace. Tasks are stored in SQLCipher. The database key is derived from the key kept in the system vault.
- If the local data cannot be opened, the app says why and offers what solves it. With a locked vault, **Allow access to the vault** (Permitir acesso ao cofre) reads it again. With a disk error, **Open my data** (Abrir meus dados) reads the folder again. Data from a newer version needs an app update.
- **Settings → Workspaces → Recovery key** (Chave de recuperação) creates an optional 28-character code that opens everything stored on this computer if the system vault loses the key. The app shows the code once and never stores it. Creating another code replaces the earlier one. When the vault key is gone or does not open the data, the app asks for the code, checks it against the data, and puts the key back in the vault. The code also opens the data folder copied to another computer. It does not replace a backup: it cannot help with a deleted folder or a broken disk.
- Without the code, **Open Feito empty** (Abrir o Feito vazio) moves the database files, the attachments, and the recovery key file into `recovery/<timestamp>` inside the app data folder, without deleting them, and creates a new local workspace. Servers need a new sign-in; changes that were still queued stay only in the moved files. To get the old data back, quit the app and move those files back into the data folder, replacing the new ones. Then open the app and enter the code, or restore the original vault item first.
- In **Settings → Workspaces** (Ajustes → Espaços de trabalho), choose **Connect server** (Conectar servidor), enter the installation's HTTPS origin, and sign in with your Feito account. The installation must include the sync route and have migrations applied. The certificate must be trusted by the system; for a `localhost` installation, [import the local certificate authority](../web/README.md#a-database-in-docker). Temporary passwords must be changed on the website.
- Workspaces have independent data. Linking loads the account's data. Tasks already created in the local workspace remain accessible through Settings. Use **Connect another server** (Conectar outro servidor) to add addresses and **Open** (Abrir) to switch between workspaces. Each address holds one account. Select a workspace to see its page, with sync, connection, attachments, and removal. The app syncs only the open workspace and keeps the other queues stored locally.
- **Delete local workspace** (Excluir espaço local) removes its tasks, projects, labels, attachments, and local preferences after confirmation. Remote workspaces and their queues remain available. You can create a new local workspace at any time. It starts with a few tasks and a project that show how to use the app.
- Changes in the synced workspace are saved locally before being sent. The server notifies the app of changes through SSE. The app also checks when it gains focus, when the network returns, and every 30 seconds if the notification channel is unavailable or syncing needs a retry. **Now** (Agora), on the server's page, lets you retry immediately. Signing out preserves the queue and requires authentication before sending it again.
- In **Settings → Workspaces**, open a server's page and turn **Sync** (Sincronizar) off to keep working locally. The pause survives an app restart. Turning it back on sends queued edits and pulls updates when that workspace is open.
- **Remove from this computer** (Remover deste computador) deletes an account's tasks, queue, and attachment copies from here. Nothing changes on the server. When something has not been sent yet, the app says what would be lost and offers to send it first.
- If two edits compete for the same task field, the most recent wins, with a stable tie-breaker. Deletions take precedence over late edits. Operations that no longer apply are reported in Settings. A rejection blocking the queue can be discarded after confirmation. Structural changes to projects, sections, and labels still follow the revisions used by the website.
- In a synced project, **Share** (Compartilhar) lets you enable or disable the linked installation's public link, copy the address, and open it in the browser. This action requires a server connection. In a local workspace, the button indicates that you need to connect to a server.
- **Settings → Data** (Ajustes → Dados) imports Todoist files, exports a backup, and restores one into a new workspace without changes, replacing the starter tasks. Each project's menu also imports and exports. Exports use the copy on the computer, work offline, and are saved to the Downloads folder without replacing existing files. In a synced workspace, imports go through the server and need a connection, active sync, and an empty queue.
- Tasks accept files, photos, and audio recorded in the app. In the local workspace, files of up to 200 MB are encrypted in the `attachments` folder of the app's data, and are deleted with their task or with the workspace. A backup of the local workspace with attachments is a ZIP with `dados.json`, the files in `anexos/`, and an index in `anexos.json`. It is not encrypted. Restoring it in a new local workspace brings the files back, and if one of them fails, nothing is restored. On the website or in a synced workspace, restore only the extracted `dados.json`, without the attachments. In a synced workspace, the originals stay on the server, and the app keeps encrypted copies of the ones you open or add, so they open right away and without a connection. Files added offline wait on this computer and are uploaded when the connection returns. **Settings → Workspaces** sets the disk limit for all copies, 2 GB by default. When it fills up, the copies unopened for the longest leave. Files still to be uploaded and those of the local workspace never leave by themselves. Each account's page can clear its copies or stop keeping them. The system asks for microphone access before the first recording. On Linux the WebView does not offer recording, so the app suggests uploading a file instead.
- **Settings → MCP** (Ajustes → MCP) lets assistants, such as Claude Code, Claude Desktop, and Codex, read, create, edit, move, complete, and reopen tasks, read and add comments, read attachments, see completed tasks, create, edit, and archive projects, create and edit sections, and create and rename labels. Choose where they get the tasks. **This computer** (Este computador) uses the open workspace, local or synced, and Feito must be running. This access starts off. **Server** (Servidor) uses the account on the connected Feito server, even with Feito closed, and needs a server that offers MCP. In either case, use **Connect** (Conectar) for Claude Desktop, Claude Code, or Codex. Feito adds its own entry to the assistant’s settings, and **Disconnect** (Desconectar) removes it. There is one entry, so connecting in the other mode replaces it. In server mode, Feito also creates an access key for that client, stores it in the assistant’s settings, and revokes it when you disconnect. The same screen lists and revokes the account's keys, and creates keys for assistants on other computers. For Claude Desktop, the previous file is kept beside it as `claude_desktop_config.feito-backup.json`. Codex shares its settings between the app and CLI. After connecting, restart the Codex app or open a new CLI session. For another computer, copy the configuration shown after creating a key. Every answer names the workspace it used. There is no tool for deleting tasks or sections. What the assistant reads is sent to its AI service.
- **Focus** (Foco), in the sidebar, runs focus sessions in cycles of focus and break. Press F, use **Focus** (Focar) in the top bar, or **Focus on this task** (Focar nesta tarefa) in a task menu, and choose tasks, a project, or no plan. Nothing starts on its own: at the end of each phase the app plays a sound, shows a system notification, and waits for you to click. The timer is the same on every device of a synced account. The session summary lists the tasks completed during it and keeps a note.
- Password changes and task links remain available on the website.

## Development

Use Node.js 24, pnpm 10, and stable Rust. Install the Tauri prerequisites for the target platform. On Linux, credential storage requires a Secret Service available in the desktop session. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

From the monorepo root:

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

Feito Dev uses a separate profile (`app.feito.desktop.dev`) and starts with a new workspace. Its SQLite encryption key is stored in `workspace.key` next to the database, so hot reloads and restarts can reopen it without accessing the system vault. Use test data and test accounts in this profile. Packaged builds use the system vault.

In `apps/desktop`, use `pnpm tauri build` to build the app. To validate without generating an installer, use `pnpm tauri build --debug --no-bundle`. The commands `pnpm typecheck`, `pnpm test`, `cargo fmt --check --manifest-path src-tauri/Cargo.toml`, and `cargo test --locked --manifest-path src-tauri/Cargo.toml` check both layers.

From the root, run `pnpm --filter @feito/web exec playwright test -c playwright.desktop.config.ts` to check opening the local workspace and using context menus with Chromium and a simulated Tauri bridge. To check production assets and on-demand screen loading, first run `pnpm --filter @feito/desktop build` and run the suite with `FEITO_DESKTOP_PREVIEW=1`. The suite covers Linux, Windows, and macOS title bars, as well as a narrow window in dark mode, and fails on unhandled JavaScript errors. The bridge is in `apps/web/tests/desktop/fixtures.ts`; when changing the native API, update this simulation too. Failure traces are stored in `apps/web/test-results/desktop/`, separate from web tests in `apps/web/test-results/web/`.

## CI and releases

GitHub Actions runs desktop checks on pull requests, pushes to `main` and `dev`, version tag pushes, and manual runs. Packaging runs on `vX.Y.Z` tag pushes and manual runs. To test packaging, open **Actions → Desktop CI and Release → Run workflow**. Installers are available as workflow run artifacts. To publish or fix assets for an existing release, run the workflow on a branch whose `tauri.conf.json` matches the release version and provide the tag in `release_tag`.

| Platform | Architecture | Packages |
| --- | --- | --- |
| Linux | x64 and ARM64 | `.deb`, `.rpm`, and AppImage |
| Windows | x64 | `.msi` and `-setup.exe` |
| Windows | ARM64 | `-setup.exe` |
| macOS | Intel and Apple Silicon | `.dmg` and the update package `.app.tar.gz` |

The workflow renames Windows, macOS, and AppImage files to `Feito-<version>-<system>-<architecture>`, with `x64` or `arm64` on Windows and macOS and `x86_64` or `aarch64` on Linux. For example: `Feito-1.0.0-windows-x64-setup.exe`, `Feito-1.0.0-macos-arm64.dmg`, and `Feito-1.0.0-linux-x86_64.AppImage`. `.deb` and `.rpm` packages keep Tauri's native format in lowercase, such as `feito_1.0.0_amd64.deb` and `feito-1.0.0-1.x86_64.rpm`. Publishing again to an existing release does not remove assets uploaded under other names.

Each package except the `.dmg` also produces a `.sig` file, signed with the updater key. The publish job turns those signatures into `latest.json`, attaches it to the release, and copies it to the fixed `updater` release, whose `latest.json` the app reads. A fixed address is needed because GitHub's `/releases/latest` skips the `-beta` prereleases. The public key is in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. The private key is the `TAURI_SIGNING_PRIVATE_KEY` repository secret, with its password, if any, in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a copy of the private key outside the repository: without it, installed apps cannot accept new updates, and replacing the key requires reinstalling the app by hand. Local `pnpm tauri build` runs do not create update packages and need no key.

Push a `vX.Y.Z` tag matching the `version` field in `src-tauri/tauri.conf.json`. The same tag publishes versioned web Docker images. [Release walkthrough](../../docs/03-operations.md#releases)

Pushing the tag publishes the GitHub release after the six targets generate all 11 installers, the two macOS update packages, and `latest.json`. A manual run with `release_tag` also publishes or updates assets for an existing release. macOS packages are signed with a fixed self-signed certificate, without Apple notarization. The fixed identity lets macOS remember "Always Allow" for the Feito keychain item across updates. Generate the certificate once with `scripts/macos-signing-cert.sh` and store its output as the `MACOS_CERTIFICATE` and `MACOS_CERTIFICATE_PASSWORD` repository secrets. Without the secrets, the workflow falls back to an ad hoc signature, and macOS asks for keychain access again after every update. After the first update that changes the signing identity, macOS asks once more. Windows installers are not signed for distribution.

[Implementation guide](docs/tauri-implementation-guide.md)
