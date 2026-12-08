---
name: release
description: Publish a new Feito release (web and desktop together) from dev to main, with a vX.Y.Z tag, a GitHub release, installers and images. Use when the user asks for a new release, version, or tag.
---

# Publishing a Feito release

Follow this flow and stop to report if any step fails.

1. Review the working tree. Commit pending changes in separate Conventional Commits on `dev`, keeping unrelated changes out.
2. Bump the version if it hasn't been bumped yet. Use the version the user specifies. Otherwise, review the changes since the latest release tag and use a minor bump if the release adds any user-facing functionality, even if it also includes fixes. Use a patch bump for a fixes-only release. Web and desktop always advance together to the same `X.Y.Z`: update `apps/web/package.json` and `apps/desktop/src-tauri/tauri.conf.json`, and keep `apps/desktop/package.json` aligned. Confirm it with `RELEASE_TAG=vX.Y.Z node scripts/check-release-version.mjs`.
3. Run `pnpm typecheck` and `pnpm test` locally with Node 24. Run the E2E specs related to the change against a disposable PostgreSQL (`scripts/new-env.sh` in a private directory, a `docker compose -p` project of its own, `pnpm db:migrate`), and remove the container afterward.
4. Push `dev` and wait for the Web and Desktop workflows to finish on the pushed commit. If one fails, read the log or the `playwright-failure` artifact, fix the cause with a regression test, and push again. Never promote a commit with a failing CI.
5. With both workflows green, fast-forward `main` to `dev` (`git push origin dev:main`), create the annotated `vX.Y.Z` tag on the same commit, and push it.
6. Create the GitHub release with `gh release create vX.Y.Z --verify-tag --title "Feito vX.Y.Z"`, using `--prerelease` for `-beta` versions. The desktop workflow attaches the installers to an existing release.
7. Write the release notes in English. Use `## What's New` and `## Fixes` with short bold summaries based on `git log vPREVIOUS..vX.Y.Z`, and end with the `**Full Changelog**` link. Group related commits, leave out tests, docs, and chores, and describe the effect for the person using the app.
8. Wait for the tag workflows. Confirm that the release is published (not a draft) with all 11 installers attached, and that the images were published. Report what passed, what was fixed along the way, and what was not checked locally.

See [Releases](../../../docs/03-operations.md#releases) and the [installer matrix](../../../apps/desktop/README.md#ci-and-releases).
