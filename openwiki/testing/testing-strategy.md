---
type: testing
title: Testing strategy
description: How Nuphos is tested across apps — backend Bun tests with a global preload, process isolation for module mocks and a real-MongoDB suite; Desktop Node tests, component tests and guard tests; runtime, OpenAB, CLI, iOS and Android suites; and the `bun run e2e` scenario harness that drives the real Desktop, backend and OpenAB with a deterministic ACP agent.
tags: [testing, ci, e2e, bun, node-test]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-c27bd855f5aa40a6135cf492
    resource: repo://.github/workflows/mexerica-pr-checks.yml
  - id: openwiki-source-75d2da90233d5027002ec89e
    resource: repo://apps/backend/bunfig.toml
  - id: openwiki-source-b20c951a81d630a7bb71e01e
    resource: repo://apps/backend/src/test-preload.ts
  - id: openwiki-source-bd419873501c28f93dc23d21
    resource: repo://apps/desktop/package.json
  - id: openwiki-source-c3a7d64c7c697529fa8c6c42
    resource: repo://apps/desktop/scripts/test-ui.mjs
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-e33b3ffc5d818087ed0a9921
    resource: repo://scripts/e2e/acp-fixture.mjs
  - id: openwiki-source-a58b25bea03005471c0d3390
    resource: repo://scripts/e2e/run.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Testing strategy

Every app has its own test runner, and CI runs only the suites a change can
affect (see [Repository tooling](../architecture/repository-layout-and-tooling.md#ci-workflow-set)).
This fork's own pull-request check, `mexerica-pr-checks.yml`, runs typecheck
and lint on GitHub-hosted runners and keeps the backend and Desktop suites in a
separate `heavy-tests` job meant for an isolated runner.
Repository tooling has its own Node tests (`bun run test` at the root).

| Area                    | Runner                               | Where                                                                                |
| ----------------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| Backend                 | `bun test`                           | `apps/backend/src/**/*.test.ts` (~950 files), `*.mongo.test.ts` (~50)                |
| Desktop                 | Node test runner with type stripping | `electron/**/*.test.ts`, `src/**/*.test.ts`, `local-runtime/*.test.mjs` (~800 files) |
| Desktop components      | `bun test`, one process per file     | `pnpm test:ui` (`scripts/test-ui.mjs`)                                               |
| Runtime image           | Node tests                           | `apps/runtime/test/`                                                                 |
| OpenAB                  | `cargo test`                         | inline `#[cfg(test)]` modules and `openab/tests/`                                    |
| CLI                     | `cargo test` + shell                 | `apps/cli/tests/`, `install.test.sh`                                                 |
| iOS                     | XCTest / XCUITest                    | `apps/ios/tests/`, `apps/ios/UITests/`                                               |
| Android                 | JUnit, instrumentation               | `app/src/test`, `app/src/androidTest`                                                |
| Dev and release scripts | Node test runner                     | `scripts/*.test.*`, `eslint-rules/*.test.mjs`                                        |
| End to end              | scenario harness                     | `scripts/e2e/`                                                                       |

## Backend

- **Global preload** (`apps/backend/bunfig.toml` → `src/test-preload.ts`) sets
  environment variables before any module loads, because `@/config` freezes on
  first import and a per-file setup would be too late in a full run. It pins
  values a developer's `.env` must not change, sets required secrets for token
  and cipher round-trips, and strips credentials inherited from a Nuphos runtime
  so tests never call the real API with a real token.
- **Process isolation for module mocks**: `mock.module` registrations are
  process-wide in Bun, so suites that mock contended modules can answer each
  other's calls. CI derives (by grep, not a hand-kept list) which suites mock those
  modules or load the whole app, and runs each of them in its own process; the
  rest share one.
- **Real MongoDB**: `*.mongo.test.ts` suites check what the database itself does
  with a document. CI starts MongoDB as a single-node replica set (transactions
  need one, as in `deploy/compose`) and runs them in their own process with a real
  `MONGODB_URI`, while unit tests keep an unreachable address.
- `config.env-sync.test.ts` enforces the environment-variable rules (see
  [Backend configuration](../backend/server-bootstrap-and-config.md#configuration-rule)).
- CI also typechecks, lints (type-aware ESLint) and builds the Docker image.

## Desktop

`pnpm test` runs Node's test runner over the main-process, renderer-logic and
local-runtime tests with `--experimental-strip-types` and module mocks. Some tests
only run on macOS (keychain, macOS paths), which is why a macOS CI job exists for
packaging changes. **Guard tests** keep conventions from regressing, for example
`primitiveGuard.test.ts` (no raw `<select>` or restyled controls),
`toastErrorGuard.test.ts` (no toast built from a caught error) and
`app-paths.test.ts` (the userData import stays first). Component tests run each
file in its own `bun test` process (`scripts/test-ui.mjs`), discovered by name.

## Mobile

- **iOS**: unit tests on every relevant change; UI tests take about an hour, so
  they run nightly and on demand (`ios-ui.yml`), with `tests/ui-evidence.sh`
  proving a new UI test fails before a fix and passes after (see [iOS](../clients/ios.md#tests)).
- **Android**: JVM tests, synthetic device fixture tests and opt-in live tests
  against a dedicated account (see [Android](../clients/android.md#tests)).

## End-to-end scenarios

`bun run e2e` (`scripts/e2e/run.ts`) drives **the real Desktop app** against a
real backend, database and OpenAB, with a **deterministic agent** in place of a
model:

- `scripts/e2e/acp-fixture.mjs` is a scripted model substitute behind the real
  OpenAB executable and ACP transport; it uses no network tools, credentials or
  inference, so no model account or network access is needed.
- The harness starts MongoDB (`mongod` on `PATH` or Docker), the backend, OpenAB
  (built by `apps/desktop/local-runtime/prepare.mjs`, or `OPENAB=<binary>`) and
  Desktop, all on free ports with their own profile; it never touches a running
  `bun run dev`.
- Scenarios (`scripts/e2e/*-scenarios.ts`) are flows people take: sign in, send
  and read a reply, queue and stop, answer questions from the card and the inbox,
  Bots and channels, Boxes, approvals, access control, browser hand-back, and
  more. Dedicated entry points exist in the root `package.json`
  (`e2e:reminders`, `e2e:trigger-filters`, `e2e:vault`, …).
- Logs and a screenshot after each scenario go to the directory the run prints
  (`E2E_ARTIFACTS` to choose it).
- Policy (README): when a flow breaks after merge, the PR that repairs it adds the
  scenario that would have caught it.

In CI the e2e job is split into parts across runner lanes, is not part of the
merge queue (a flaky run would eject the PR and rebuild every group behind it)
and is not a required check; the run on `main` after a merge catches failures.

## Related

- Running the full stack manually: [Local development stack](../operations/local-development.md).
