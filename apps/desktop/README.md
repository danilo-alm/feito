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

The app checks GitHub for a newer release shortly after opening and then every hour. When one exists, a **New version available** button appears in the corner of the window, and **Settings → General → Updates** shows it too, with **Check for updates** for an immediate check. **Update and restart** downloads the package for your installation type, showing its progress, verifies its signature, installs it, and reopens Feito. With **Keep using Feito**, the download continues in the background and the button in the corner turns into **Restart to update** when it is ready. Changes already saved on this computer, including the sync queue, are kept. On Linux, `.deb` and `.rpm` installations ask for the administrator password.

In a server workspace, update the Feito installation first: the app installs the update only when the server already knows the sync protocol the new version uses. The version numbers of the app and the server do not need to match. A local workspace does not depend on a server.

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

GitHub Actions runs desktop checks on pull requests, pushes to `main`, version tag pushes, and manual runs. Packaging runs on `desktop-vX.Y.Z` tag pushes and manual runs. To test packaging, open **Actions → Desktop CI and Release → Run workflow**. Installers are available as workflow run artifacts. To publish or fix assets for an existing release, run the workflow on a branch whose `tauri.conf.json` matches the release version and provide the tag in `release_tag`.

| Platform | Architecture | Packages |
| --- | --- | --- |
| Linux | x64 and ARM64 | `.deb`, `.rpm`, and AppImage |
| Windows | x64 | `.msi` and `-setup.exe` |
| Windows | ARM64 | `-setup.exe` |
| macOS | Intel and Apple Silicon | `.dmg` and the update package `.app.tar.gz` |

The workflow renames Windows, macOS, and AppImage files to `Feito-<version>-<system>-<architecture>`, with `x64` or `arm64` on Windows and macOS and `x86_64` or `aarch64` on Linux. For example: `Feito-1.0.0-windows-x64-setup.exe`, `Feito-1.0.0-macos-arm64.dmg`, and `Feito-1.0.0-linux-x86_64.AppImage`. `.deb` and `.rpm` packages keep Tauri's native format in lowercase, such as `feito_1.0.0_amd64.deb` and `feito-1.0.0-1.x86_64.rpm`. Publishing again to an existing release does not remove assets uploaded under other names.

Each package except the `.dmg` also produces a `.sig` file, signed with the updater key. The publish job turns those signatures into `latest.json`, attaches it to the release, and copies it to the fixed `desktop-updater` release, whose `latest.json` the app reads. A fixed address is needed because `/releases/latest` can point to a release whose installers are still being built. The public key is in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. The private key is the `TAURI_SIGNING_PRIVATE_KEY` repository secret, with its password, if any, in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a copy of the private key outside the repository: without it, installed apps cannot accept new updates, and replacing the key requires reinstalling the app by hand. Local `pnpm tauri build` runs do not create update packages and need no key.

To release, run **Actions → Release → Run workflow** for `desktop` and merge the pull request it opens. That creates the `desktop-vX.Y.Z` tag, which matches the `version` field in `src-tauri/tauri.conf.json`. The server has its own version and release.

Pushing the tag publishes the GitHub release after the six targets generate all 11 installers, the two macOS update packages, and `latest.json`. A manual run with `release_tag` also publishes or updates assets for an existing release. macOS packages are signed with a fixed self-signed certificate, without Apple notarization. The fixed identity lets macOS remember "Always Allow" for the Feito keychain item across updates. Generate the certificate once with `scripts/macos-signing-cert.sh` and store its output as the `MACOS_CERTIFICATE` and `MACOS_CERTIFICATE_PASSWORD` repository secrets. Without the secrets, the workflow falls back to an ad hoc signature, and macOS asks for keychain access again after every update. After the first update that changes the signing identity, macOS asks once more. Windows installers are not signed for distribution.
