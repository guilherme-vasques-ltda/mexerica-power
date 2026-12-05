---
type: architecture
title: Repository layout and tooling
description: How the Nuphos monorepo is organized, which toolchain each app uses, and the repository-wide format, lint, import-cycle, DCO and CI checks.
tags: [monorepo, tooling, ci, lint, formatting]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-c27bd855f5aa40a6135cf492
    resource: repo://.github/workflows/mexerica-pr-checks.yml
  - id: openwiki-source-3ec53a547bb1bfe26c7db448
    resource: repo://scripts/mexerica/format-ratchet.mjs
  - id: openwiki-source-dc5b12c93dee4217a5ca6c3b
    resource: repo://scripts/mexerica/changed-areas.sh
  - id: openwiki-source-2b6a0a7cdba78e540b8acaf4
    resource: repo://scripts/mexerica/pr-checks-verdict.sh
  - id: openwiki-source-e9146e148376fdf6f6f74f04
    resource: repo://.prettierrc.json
  - id: openwiki-source-5b7b09afbbf76089e78c1fca
    resource: repo://eslint-rules/index.js
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-2362c7e86cbf9065b63f202a
    resource: repo://packages/design-tokens/package.json
  - id: openwiki-source-7dda10e62926520527d54d91
    resource: repo://packages/design-tokens/README.md
  - id: openwiki-source-2c8499057673ffb3d0d7b372
    resource: repo://scripts/check-dco.sh
  - id: openwiki-source-62942015c49aeaddfcbf3d9b
    resource: repo://scripts/check-import-cycles.mjs
  - id: openwiki-source-8f321d387056c1f1e8f63ad3
    resource: repo://scripts/check-lint-config-integrity.mjs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Repository layout and tooling

Nuphos is a single Git repository holding every product surface. There is no
workspace manager tying the apps together: each app keeps its own package
manager and lockfile, and the root `package.json` only carries repository-wide
scripts and dev tools.

## Layout

| Path                     | Contents                                                                                                | Toolchain                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `apps/backend`           | Bun + Hono API server (accounts, teams, conversations, runtimes, integrations)                          | Bun (version pinned in `.bun-version`)                                |
| `apps/desktop`           | Electron + Vite + React client, plus `local-runtime/` (the runtime bundle shipped to people's machines) | Node.js 22, pnpm 10 (`packageManager` in `apps/desktop/package.json`) |
| `apps/runtime`           | Agent runtime container image (`image/`) and the vendored Rust OpenAB gateway (`openab/`)               | Docker, Node, Cargo                                                   |
| `apps/ios`               | SwiftUI app with notification, widget and share extensions                                              | Xcode                                                                 |
| `apps/android`           | Jetpack Compose app                                                                                     | Gradle (Kotlin DSL)                                                   |
| `apps/cli`               | Rust command-line client                                                                                | Cargo, toolchain pinned in `apps/cli/rust-toolchain.toml`             |
| `packages/design-tokens` | Semantic design tokens (`src/tokens.mjs`) with a Tailwind adapter used by Desktop                       | Node                                                                  |
| `deploy/`                | Self-hosting: `compose/`, `helm/`, `railway/`                                                           | Docker, Helm                                                          |
| `scripts/`               | `bun run dev` launcher, e2e harness, CI helper checks                                                   | Bun / Node                                                            |
| `eslint-rules/`          | Custom ESLint plugin (`nuphos`) shared by the lint configs                                              | Node                                                                  |
| `docs/`                  | Feature design notes, BDD specs, testing and release guides                                             | Markdown                                                              |

See [System overview](system-overview.md) for how these pieces talk to each
other at runtime.

## Root scripts

The root `package.json` exposes the cross-app entry points:

- `bun run dev` → `scripts/dev.ts`, the full local stack (see
  [Local development stack](../operations/local-development.md)).
- `bun run e2e` and the `e2e:*` variants → scenario runners under `scripts/e2e/`
  (see [Testing strategy](../testing/testing-strategy.md)).
- `bun run test` runs Node's built-in test runner over `scripts/*.test.*`,
  `eslint-rules/*.test.mjs` and `packages/*/src/*.test.mjs`. Each app has its
  own test command; the root one only covers repository tooling.
- `bun run check:cycles` → `scripts/check-import-cycles.mjs`.
- `bun run format` / `format:check` → Prettier over the whole tree.

## Formatting

Prettier is configured once at the root in `.prettierrc.json` (no semicolons,
single quotes, width 100, trailing commas), with per-app overrides so each app
keeps its existing style. Markdown has embedded-code formatting turned off. CI
runs `format:check`; an opt-in pre-commit hook in `.githooks/` runs
`prettier --check` on staged files only (enable with
`git config core.hooksPath .githooks`).

## Linting

ESLint is configured per app (`apps/backend/eslint.config.js`,
`apps/desktop/eslint.config.js`, root `eslint.config.mjs` for `scripts/` and
`eslint-rules/`), because each app has a different framework preset. The
backend config is type-aware (for example `no-floating-promises`), so it is too
slow for a commit hook.

The local `nuphos` ESLint plugin (`eslint-rules/index.js`) adds comment-hygiene
and test-safety rules: `no-large-comment-block`, `no-duplicate-comment`,
`no-history-reference-comment`, `no-orphaned-doc-comment` and
`no-unawaited-async-assertion`.

`scripts/check-lint-config-integrity.mjs` guards the configs themselves: it fails
when a hand-written config block enables a rule that cannot report (turned off by
`eslint-config-prettier`, deprecated to an inert stub, misspelled, or with an
empty visitor).

## Import-cycle ratchet

`scripts/check-import-cycles.mjs` runs madge with `skipTypeImports` over two
targets — the backend (`apps/backend/src`) and Desktop (`apps/desktop/src` and
`apps/desktop/electron`). Known cycles are recorded in
`scripts/import-cycles.baseline.json`; a new cycle fails, and a cycle that
disappeared also fails until the baseline is refreshed with
`bun run check:cycles -- --update`. The baseline can only shrink over time.

## Contribution checks

Commits must carry a Developer Certificate of Origin sign-off matching the
author (`DCO`, `CONTRIBUTING.md`); `scripts/check-dco.sh <base> <head>` enforces
this for every non-merge commit in a range and runs as the `dco` job of both
`ci.yml` and `mexerica-pr-checks.yml`.

## CI workflow set

`.github/workflows/ci.yml` is the pull-request, merge-queue and `main` workflow.
A `changes` job uses `dorny/paths-filter` to decide which app jobs run, and the
filters encode real cross-app dependencies, for example:

- backend jobs also run when `apps/desktop/electron/**`, `apps/desktop/src/api/**`
  or `apps/desktop/src/types/**` change, because backend tests import Desktop's
  local runtime and shared types;
- desktop jobs also run when `apps/runtime/image/**` changes, because the local
  runtime bundles most of the runtime image;
- the macOS desktop packaging job only runs when a packaging input changes.

In a merge group, the filter compares against the group's base ref so a group is
judged by everything it adds to `main`. Other jobs cover iOS, the CLI (Linux and
macOS), OpenAB, built-in skill install scripts, dev scripts, lint config
integrity, import cycles and the end-to-end suite.

`.github/workflows/mexerica-pr-checks.yml` is this fork's own pull-request
check, kept in a separate file so upstream updates to `ci.yml` never touch it.
It runs on pull requests to `main` only, on the exact head commit, with a
read-only token and no secrets. No job restores or saves a cache: `setup-bun`
runs with `no-cache`, all five `setup-node` steps with
`package-manager-cache: false`, and `pnpm/action-setup` has no cache by default.

`changes`, `dco`, `format` and `ok` check out the base commit in `base/` and
run its scripts and tools. `changes`, `dco` and `format` also check out the
pull request beside it, in `pr/`, and only read it; `ok` reads nothing from
the pull request. Neither tree is inside the other, so Prettier's search for
config, editorconfig and plugins never reaches the pull request's files, and
the format checker refuses to run if the two trees overlap. So a pull request
cannot loosen the checks that judge it. The check scripts in
`scripts/mexerica/` come from the base only: if the base has no such folder,
the job fails, and the pull request's copy never runs.

- `changes` runs `scripts/mexerica/changed-areas.sh`, which reads the changed
  paths NUL-separated, including deletions and both sides of a rename, and
  prints `backend` and `desktop` flags. Its filters copy the cross-app
  filters of `ci.yml`, plus `brand/assets/` for Desktop;
- `dco` runs the base's `scripts/check-dco.sh` over the pull request's
  commits;
- `format` installs the base's dependencies and runs
  `scripts/mexerica/format-ratchet.mjs`, which checks the changed files'
  contents, read from Git objects, with the base's Prettier, config and ignore
  lists. A file fails when it is new or was formatted at the merge base and is
  not anymore, or when Prettier cannot parse it; a file that was already
  unformatted there only warns, so files that came unformatted from upstream do
  not fail unrelated pull requests;
- `scripts`, `backend` and `desktop` run the pull request's own code: the
  check scripts' tests (`scripts/mexerica/pr-checks.test.sh`) and
  `bun run lint`, then typecheck and lint for each area a change touches;
- `ok` is the single result to require on `main`.
  `scripts/mexerica/pr-checks-verdict.sh` passes it only when `changes`,
  `dco`, `format` and `scripts` succeeded, each changed area succeeded, and
  only areas flagged as unchanged were skipped.

The full test suites run in `heavy-tests`, which stays skipped until the
repository variable `MEXERICA_HEAVY_TESTS_RUNNER` names a runner label for an
isolated, single-use runner. It needs approval through the
`mexerica-heavy-tests` environment, never runs for a fork's pull request, and is
not part of `ok`.

Other workflows under `.github/workflows/` handle releases
(`release-*.yml`, `runtime-release.yml`, see [Releases](../operations/releases.md)),
platform builds (`android*.yml`, `ios-ui.yml`, `desktop-windows-*.yml`),
runtime CI and dependency-update automation (`runtime-update-*.yml`).

Repository rules for CI runners are documented in the README's _Working
Guidelines_: macOS runners only for steps that need Xcode or the simulator, a
`timeout-minutes` on every job, a cancel-in-progress `concurrency` group on
pull-request workflows, and never running a fork's pull request on the
self-hosted `instabox-*` runners.
