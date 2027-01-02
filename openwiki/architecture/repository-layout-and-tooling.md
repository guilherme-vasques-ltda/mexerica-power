---
type: architecture
title: Repository layout and tooling
description: How the Mexerica monorepo is organized, which toolchain each app uses, and the repository-wide format, lint, import-cycle, DCO and CI checks.
tags: [monorepo, tooling, ci, lint, formatting]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:03:09.502Z
sources:
  - id: openwiki-source-fe8daedf3ab4f3ac98603a3d
    resource: repo://.bun-version
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-5c3d238cbd4776ae006bc519
    resource: repo://.github/workflows/mexerica-pr-checks.yml
  - id: openwiki-source-e9146e148376fdf6f6f74f04
    resource: repo://.prettierrc.json
  - id: openwiki-source-faf9b23d544f7b940f16665f
    resource: repo://apps/backend/Dockerfile
  - id: openwiki-source-b2229ecd768c1f89caaaf3dc
    resource: repo://apps/extension/package.json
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
  - id: openwiki-source-b9bee0a5b4c346a45e20be17
    resource: repo://scripts/check-layer-imports.mjs
  - id: openwiki-source-8f321d387056c1f1e8f63ad3
    resource: repo://scripts/check-lint-config-integrity.mjs
  - id: openwiki-source-f0edebba50a6337f12a6a314
    resource: repo://scripts/check-path-case.mjs
  - id: openwiki-source-28c7ac6b3be108dbd3e23aad
    resource: repo://scripts/mexerica/import-graph.mjs
  - id: openwiki-source-3d8df34d26d91e1495ed0d20
    resource: repo://scripts/mexerica/pr-checks.test.sh
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Repository layout and tooling

Mexerica is a single Git repository holding every product surface. There is no
workspace manager tying the apps together: each app keeps its own package
manager and lockfile, and the root `package.json` only carries repository-wide
scripts and dev tools.

## Layout

| Path                     | Contents                                                                                                | Toolchain                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `apps/backend`           | Bun + Hono API server (accounts, teams, conversations, runtimes, integrations)                          | Bun (version pinned in `.bun-version`)                                |
| `apps/desktop`           | Electron + Vite + React client, plus `local-runtime/` (the runtime bundle shipped to people's machines) | Node.js 24, pnpm 10 (`packageManager` in `apps/desktop/package.json`) |
| `apps/runtime`           | Agent runtime container image (`image/`) and the vendored Rust OpenAB gateway (`openab/`)               | Docker, Node, Cargo                                                   |
| `apps/ios`               | SwiftUI app with notification, widget and share extensions                                              | Xcode                                                                 |
| `apps/android`           | Jetpack Compose app                                                                                     | Gradle (Kotlin DSL)                                                   |
| `apps/extension`         | Standalone Chrome side panel, annotations and browser integration                                       | TypeScript and Bun                                                    |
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
- `bun run test` runs Node's built-in test runner over `brand/*.test.ts`,
  `scripts/*.test.*`, `eslint-rules/*.test.mjs` and the `packages/*/src` tests,
  and runs `bun test` for two packages. Each app has its own test command; the
  root one only covers repository tooling.
- `bun run check:changed` → `scripts/check-changed.mjs`.
- `bun run check:cycles` → `scripts/check-import-cycles.mjs`.
- `bun run check:layers` → `scripts/check-layer-imports.mjs`.
- `bun run check:path-case` → `scripts/check-path-case.mjs`.
- `bun run format` / `format:check` → Prettier over the whole tree.

## Formatting

Prettier is configured once at the root in `.prettierrc.json` (no semicolons,
single quotes, width 100, trailing commas), with per-app overrides so each app
keeps its existing style. Markdown has embedded-code formatting turned off. CI
runs `format:check`. `bun install` sets `core.hooksPath` to `.githooks/mexerica`
when no hooks path is set; that pre-push hook checks the lint, types and format
of what is pushed. `.githooks/pre-commit` runs `prettier --check` on staged
files only and is enabled with `git config core.hooksPath .githooks`.

## Linting

ESLint is configured per app (`apps/backend/eslint.config.js`,
`apps/desktop/eslint.config.js`, root `eslint.config.mjs` for `scripts/` and
`eslint-rules/`), because each app has a different framework preset. The backend
config is type-aware (for example `no-floating-promises`), so it is too slow for
a commit hook.

The local `nuphos` ESLint plugin (`eslint-rules/index.js`) adds comment-hygiene
and test-safety rules (`no-large-comment-block`, `no-duplicate-comment`,
`no-history-reference-comment`, `no-orphaned-doc-comment` and
`no-unawaited-async-assertion`) and four that require a shared helper:
`no-local-record-guard` for `isRecord`, `no-raw-duplicate-key` for
`isDuplicateKey`, `no-raw-sha256` for `sha256Hex` and `no-raw-subscribe` for
`subscribeTo`.

`scripts/check-lint-config-integrity.mjs` guards the configs themselves: it
fails when a hand-written config block enables a rule that cannot report (turned
off by `eslint-config-prettier`, deprecated to an inert stub, misspelled, or
with an empty visitor).

## Import-cycle ratchet

`scripts/check-import-cycles.mjs` builds a runtime import graph, with type-only
imports erased, and runs madge on it over two targets — the backend
(`apps/backend/src`) and Desktop (`apps/desktop/src` and
`apps/desktop/electron`). Known cycles are recorded in
`scripts/import-cycles.baseline.json`; a new cycle fails, and a cycle that
disappeared also fails until the baseline is refreshed with
`bun run check:cycles -- --update`. The baseline can only shrink over time.

## Layer imports

Unlike the cycle check, `bun run check:layers` compares import counts per
boundary with `scripts/layer-imports.baseline.json`. It scans production
JavaScript and TypeScript in the backend, Desktop renderer, Electron and shared
packages. Renderer imports from Electron have separate ceilings for runtime and
type-only dependencies.

A missing ceiling or a count above it fails the check. A lower count passes and
identifies a ceiling that can be tightened. The PR checks run both the scanner's
unit tests and the repository scan.

## Path collisions

The path check compares Git-tracked file and directory names after Unicode NFC
normalization and lowercasing. It also checks script module names across
extensions and against directory `index` modules. This catches ambiguous imports
even on a case-sensitive development machine. Stage new files before running the
check so Git includes them.

## Contribution checks

Commits must carry a Developer Certificate of Origin sign-off matching the
author (`DCO`, `CONTRIBUTING.md`); `scripts/check-dco.sh <base> <head>` enforces
this for every non-merge commit in a range and runs as the `dco` job of both
`ci.yml` and `mexerica-pr-checks.yml`.

## CI workflow set

The active pull-request workflow is `mexerica-pr-checks.yml`. It checks
sign-offs and formatting, selects scripts, backend and Desktop jobs by changed
paths, and collects the required results in `Mexerica PR checks ok`. Selected
backend and Desktop jobs include unit tests; Desktop also runs component tests.
The additional `heavy-tests` suites are conditional, limited to same-repository
PRs and outside that verdict. `mexerica-pr-verdict.yml` handles the follow-up
verdict. Do not infer coverage from inherited `ci.yml` alone. See
[Testing](../testing/testing-strategy.md) and the
[working guidelines](../../README.md#working-guidelines).
