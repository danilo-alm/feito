---
name: release
description: Publish a new Feito release (web and desktop together) through release-please, with a vX.Y.Z tag, a GitHub release, installers, images and the server deploy. Use when the user asks for a new release, version, or tag.
---

# Publishing a Feito release

Own the release through publication. Diagnose, fix, and rerun failed checks. Report a blocker only if you cannot resolve it within the release scope.

For GitHub Actions, start one `gh run watch <run-id> --exit-status` per run in the background and wait for completion using the tool's wait or notification mechanism. Avoid minute-by-minute status or log checks while a watcher is active. Open job logs or download artifacts when a run fails or there is concrete evidence it has stalled. Report meaningful state changes and resume the release as soon as the required runs finish.

The version, changelog, tag, and GitHub release come from [release-please](../../../release-please-config.json). `main` accepts changes only through pull requests, so never push to it directly and never bump versions by hand.

1. Review the working tree and the open pull requests to `main`. Each pending change belongs on its own short-lived branch from an up-to-date `main`, with its own pull request titled as a Conventional Commit: the pull request is squash-merged, so its title becomes the commit that decides the version (`feat` bumps the minor and `fix` bumps the patch, keeping the `-beta` suffix) and the changelog line.
2. If dependencies changed since the last release, run `node scripts/generate-licenses.mjs` and include the updated `apps/web/public/third-party-licenses.txt` in the pull request that changed them, or in a `chore` pull request of its own.
3. Run `pnpm typecheck` and `pnpm test` locally with Node 24. Run the E2E specs related to the change against a disposable PostgreSQL (`scripts/new-env.sh` in a private directory, a `docker compose -p` project of its own, `pnpm db:migrate`), and remove the temporary Compose project afterward. If a check fails, diagnose the cause. Fix product regressions with regression coverage, update stale tests to assert the current intended behavior, and correct local environment issues. Commit each fix on the branch it belongs to and rerun the affected checks.
4. Push each branch, open its pull request to `main` (`gh pr create --base main`), and wait for the Web and Desktop checks on its head commit. If either fails, read the job logs or the `playwright-failure` artifact, fix it on that branch, and push again.
5. With the checks green, merge each pull request with `gh pr merge --squash --delete-branch`. Wait for the `release` job on `main`, which opens or updates the `chore(release): bump Feito to X.Y.Z-beta` pull request.
6. Review the release pull request: the version must match the changes, and `version.txt`, both `package.json` files, `tauri.conf.json`, `Cargo.toml`, and `Cargo.lock` must carry it. Reword the changelog in the pull request body only if a line would confuse the person using the app. Wait for its checks and merge it (`gh pr merge --squash`). The `release` job then creates the `vX.Y.Z-beta` tag and the GitHub release with the changelog as notes.
7. Update the local `main`: `git switch main && git pull --ff-only`.
8. Wait for both tag workflows. Diagnose any failures, retry recoverable publishing jobs, and keep the release tag on the validated commit. Confirm that the release is published (not a draft) with all 11 installers, the two macOS `.app.tar.gz` update packages, and `latest.json` attached, that the `updater` release's `latest.json` shows the new version, that the versioned images were published, and, when `FEITO_DEPLOY_ENABLED` is on, that the `deploy` job updated the server (`GET /api/health`). Report what passed, what was fixed along the way, and what was not checked locally.

See [Releases](../../../docs/03-operations.md#releases) and the [installer matrix](../../../apps/desktop/README.md#ci-and-releases).
