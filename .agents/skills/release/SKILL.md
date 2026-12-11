---
name: release
description: Publish a new Feito release (web and desktop together) from dev to main, with a vX.Y.Z tag, a GitHub release, installers and images. Use when the user asks for a new release, version, or tag.
---

# Publishing a Feito release

Own the release through publication. Diagnose, fix, and rerun failed checks. Report a blocker only if you cannot resolve it within the release scope.

For GitHub Actions, start one `gh run watch <run-id> --exit-status` per run in the background and wait for completion using the tool's wait or notification mechanism. Avoid minute-by-minute status or log checks while a watcher is active. Open job logs or download artifacts when a run fails or there is concrete evidence it has stalled. Report meaningful state changes and resume the release as soon as the required runs finish.

1. Review the working tree and commit all pending project changes on `dev`, grouped into separate Conventional Commits.
2. Bump the version if it hasn't been bumped yet. Use the version the user specifies. Otherwise, review the changes since the latest release tag and use a minor bump if the release adds any user-facing functionality, even if it also includes fixes. Use a patch bump for a fixes-only release. Web and desktop always advance together to the same `X.Y.Z`: update `apps/web/package.json` and `apps/desktop/src-tauri/tauri.conf.json`, and keep `apps/desktop/package.json`, the desktop Cargo manifest and lockfile, and the MSI version aligned. Confirm it with `RELEASE_TAG=vX.Y.Z node scripts/check-release-version.mjs`.
3. Run `pnpm typecheck` and `pnpm test` locally with Node 24. Run the E2E specs related to the change against a disposable PostgreSQL (`scripts/new-env.sh` in a private directory, a `docker compose -p` project of its own, `pnpm db:migrate`), and remove the temporary Compose project afterward. If a check fails, diagnose the cause. Fix product regressions with regression coverage, update stale tests to assert the current intended behavior, and correct local environment issues. Commit each fix and rerun the affected checks. Repeat until all required local checks pass.
4. Push `dev` and wait for the Web and Desktop workflows to finish on the exact pushed commit. If either fails, read the job logs or the `playwright-failure` artifact. Fix the code, test, or CI configuration as appropriate, validate the fix locally, commit it, and push again. Repeat until both workflows pass on the same commit.
5. With both workflows green, confirm that local and remote `dev` still point to the checked commit. Fast-forward `main` to that commit (`git push origin dev:main`), create the annotated `vX.Y.Z` tag on the same commit, and push it.
6. Write the release notes in English. Use `## What's New` and `## Fixes` with short bold summaries based on `git log vPREVIOUS..vX.Y.Z`, and end with the `**Full Changelog**` link. Group related commits, leave out tests, docs, and chores, and describe the effect for the person using the app.
7. Create the GitHub release with `gh release create vX.Y.Z --verify-tag --title "Feito vX.Y.Z" --notes-file PATH`, using `--prerelease` for `-beta` versions. The desktop workflow attaches the installers to an existing release.
8. Wait for both tag workflows. Diagnose any failures, retry recoverable publishing jobs, and keep the release tag on the validated commit. Confirm that the release is published (not a draft) with all 11 installers, the two macOS `.app.tar.gz` update packages, and `latest.json` attached, that the `updater` release's `latest.json` shows the new version, and that the images were published. Report what passed, what was fixed along the way, and what was not checked locally.

See [Releases](../../../docs/03-operations.md#releases) and the [installer matrix](../../../apps/desktop/README.md#ci-and-releases).
