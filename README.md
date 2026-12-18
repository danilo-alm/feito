# Feito

**English** | [Português (Brasil)](README.pt-br.md)

Feito is a personal task app you host on your own computer or server. Capture tasks in Inbox, plan your day with Today and Upcoming, and organize projects in lists or boards. The app supports subtasks, labels, priorities, and recurring tasks, as well as Todoist imports and data exports. Task and project data is stored encrypted. The interface follows your browser or system language, with English as the fallback, and you can change it in Settings.

> _Screenshot coming soon._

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

`pnpm typecheck`, `pnpm test`, and `pnpm build` check both apps. See [Operations and maintenance](docs/03-operations.md) for web development mode, tests, and releases.

## Documentation

- [Operations and maintenance](docs/03-operations.md)
- [Architecture](docs/01-architecture-and-stack.md)
- [API](docs/02-backend-endpoints.md)
- [Motion and interaction](docs/04-motion-and-interaction.md)
- [Brand](docs/05-brand.md)
- [Local storage and sync](docs/06-local-first-and-sync.md)
- [Product engine: adding fields and commands](docs/07-product-engine.md)

## Contributing

Read the [contributing guide](CONTRIBUTING.md) before opening an issue or a pull request. Everyone who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Report vulnerabilities privately, as described in the [security policy](SECURITY.md). Don't open a public issue.

## License

Feito is free software under the [GNU General Public License v3.0](LICENSE).
