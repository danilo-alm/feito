# Feito

**English** | [Português (Brasil)](README.pt-br.md)

Feito is a personal task app you host on your own computer or server. See it at [getfeito.app](https://getfeito.app).

![Feito in dark mode showing the New home project in Board view](docs/feito-board.png)

## Features

- **Plan your day**: capture tasks in Inbox, then work from Today and Upcoming.
- **Organize**: projects in List, Board, Calendar, and Table views, with sections, subtasks, labels, priorities, recurring tasks, and search.
- **Keep the details**: descriptions in Markdown, comments, and attachments, including files, photos, and recorded audio.
- **Focus**: Pomodoro sessions tied to your tasks, with the same timer on every device of a synced account.
- **Share**: a read-only public link to a project.
- **Work offline**: in the browser and on the desktop, with a server or in a workspace without an account.
- **Connect assistants**: Claude Code, Claude Desktop, Codex, and other MCP clients can read and update your tasks.
- **Bring your data**: import from Todoist, and export or restore backups.
- **Make it yours**: light and dark themes, a cozy or classic style, and an interface in English, Portuguese (Brazil and Portugal), Spanish, French, Italian, or German.

Registration is closed, each account is isolated, and task and project data is stored encrypted.

## Getting started

- **[Web](apps/web/README.md)**: install on your computer or server with Docker Compose and access it from a browser, including on mobile.
- **[Desktop](apps/desktop/README.md)**: download the installer for macOS, Windows, or Linux. Use it on its own, with tasks stored on this computer, or sync with a web installation.

## Development

Use Node.js 24 and pnpm 10. For desktop development, also install stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

Run `pnpm dev:landing` from the repository root to open the landing page at [http://127.0.0.1:1440](http://127.0.0.1:1440). See the [landing page guide](apps/landing/README.md) for generating the app screenshots and testing the production build.

`pnpm typecheck`, `pnpm test`, and `pnpm build` check both apps. The [agent guidelines](AGENTS.md) describe the project layout, the other commands, and the conventions.

## License

[GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE).

Feito includes an [additional permission for the Apple App Store and Google Play](COPYING.stores). By submitting a [contribution](CONTRIBUTING.md), you grant the same permission under section 7 of the AGPLv3.
