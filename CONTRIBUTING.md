# Contributing to Feito

**English** | [Português (Brasil)](CONTRIBUTING.pt-br.md)

Thanks for your interest in Feito. The project is in beta and has a single maintainer, so please read this guide before you open an issue or a pull request.

## Before you start

- **Bugs and ideas**: open an [issue](https://github.com/danilo-alm/feito/issues). For a bug, describe what you expected, what happened, the steps to reproduce it, and the version and app (web, desktop, or mobile). For a new feature or a larger change, open an issue first and wait for a reply before writing code.
- **Security problems**: don't open a public issue. Follow the [security policy](SECURITY.md).
- **Conduct**: everyone who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Compatibility**: Feito builds for its current version only. Don't add compatibility layers, fallbacks, or options that exist only to keep older installations working. Stored data must never be lost: migrate it instead.

[AGENTS.md](AGENTS.md) describes the architecture and the code conventions in detail. It applies to people as well as coding agents.

## Setting up

Use Node.js 24 and pnpm 10. For the desktop app, also install stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Integration tests need PostgreSQL 18 and Garage, which `compose.yaml` starts.

```sh
pnpm install --frozen-lockfile
pnpm dev:desktop
```

[Operations and maintenance](docs/03-operations.md) covers web development mode, environment files, and tests. Keep environment files and keys outside the checkout, and use synthetic data and a disposable database.

## Making a change

1. Fork the repository and create a branch from an up-to-date `main`, named `<type>/<topic>`, for example `fix/offline-sync`.
2. Keep the change within its scope. When you change a contract, update the types, callers, tests, and documentation. Before adding a task field or a command, read the [product engine guide](docs/07-product-engine.md).
3. Interface changes go to both web and desktop, through a shared component in `packages/ui` whenever possible. Check desktop and mobile widths, light and dark themes, keyboard navigation, and reduced motion.
4. When you fix a bug, add a regression test at the layer that reproduces it.

## Checks

Run the checks related to your change before opening the pull request:

```sh
pnpm typecheck
pnpm test
pnpm build
```

Integration, end-to-end, and desktop native tests are listed in the [Tests section of AGENTS.md](AGENTS.md#tests). The CI runs them on every pull request.

## Commits and pull requests

- Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<scope>): <description>`. `feat` is for something new to the person using the app and `fix` for corrected behavior; both appear in the changelog. Refactors, tests, docs, CI, and tooling use `refactor`, `test`, `docs`, `ci`, `build`, or `chore`.
- Open the pull request against `main` with a Conventional Commit title, since it becomes the single squashed commit on `main`. In the description, say what changed, why, and how you tested it, and link the issue with `Closes #<number>`.
- Don't bump versions or edit `CHANGELOG.md`: [release-please](release-please-config.json) handles both.

## License

By contributing, you agree that your contributions are licensed under the [GNU General Public License v3.0](LICENSE), the same license as the project.
