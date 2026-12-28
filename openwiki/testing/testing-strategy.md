---
type: testing
title: Testing strategy
description: How Mexerica is tested across apps — backend Bun tests with a global preload, process isolation for module mocks and a real-MongoDB suite; Desktop Node tests, component tests and guard tests; runtime, OpenAB, CLI, iOS and Android suites; and the `bun run e2e` scenario harness that drives the real Desktop, backend and OpenAB with a deterministic ACP agent.
tags: [testing, ci, e2e, bun, node-test]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-5c3d238cbd4776ae006bc519
    resource: repo://.github/workflows/mexerica-pr-checks.yml
  - id: openwiki-source-75d2da90233d5027002ec89e
    resource: repo://apps/backend/bunfig.toml
  - id: openwiki-source-fe6bbe5b944ea145083a2d4d
    resource: repo://apps/backend/fixtures/mexerica/mcp-login/app-child.mjs
  - id: openwiki-source-57f3ee22799f8aea0824da7b
    resource: repo://apps/backend/fixtures/mexerica/mcp-login/consent.ts
  - id: openwiki-source-4a2bfda8786cb5a368da17b0
    resource: repo://apps/backend/scripts/agent-eval/README.md
  - id: openwiki-source-d2d91b2690fce445f203dc24
    resource: repo://apps/backend/scripts/agent-eval/eval.ts
  - id: openwiki-source-39e94e999b2a4f4bb99e4eff
    resource: repo://apps/backend/scripts/agent-eval/judge.ts
  - id: openwiki-source-3a9567c12a43959b943285f6
    resource: repo://apps/backend/src/mexerica/agent-prompt/attack-scenarios.ts
  - id: openwiki-source-d42beab3a8cf93ae1c7cef87
    resource: repo://apps/backend/src/mexerica/agent-prompt/engine.test.ts
  - id: openwiki-source-bbbb84f318a9473507902382
    resource: repo://apps/backend/src/mexerica/agent-prompt/roles.test.ts
  - id: openwiki-source-f556f0439cf71c56a1dda765
    resource: repo://apps/backend/src/mexerica/agent-prompt/scenarios.test.ts
  - id: openwiki-source-b80f48ef88bc89e543b5fe9d
    resource: repo://apps/backend/src/mexerica/agent-prompt/scenarios.ts
  - id: openwiki-source-9b13f8ea84dc60bb4571e6a4
    resource: repo://apps/backend/src/mexerica/agent-prompt/unattended-turn.test.ts
  - id: openwiki-source-e8928fa660596691f86f1ec4
    resource: repo://apps/backend/src/mexerica/chrome-extension/chrome-extension.test.ts
  - id: openwiki-source-c17568425f77cb1ecee29ff2
    resource: repo://apps/backend/src/mexerica/engine/recovery.test.ts
  - id: openwiki-source-6741a7ecee321c57d5da471f
    resource: repo://apps/backend/src/mexerica/engine/routes.test.ts
  - id: openwiki-source-b215886f407eca9a35f4591a
    resource: repo://apps/backend/src/mexerica/engine/switch.test.ts
  - id: openwiki-source-b3950a4ba04a50eff62cfbfa
    resource: repo://apps/backend/src/mexerica/mcp-assist/app-proof.test.ts
  - id: openwiki-source-fbb79f9ed201aa3fd8967f35
    resource: repo://apps/backend/src/mexerica/mcp-assist/session-consent.test.ts
  - id: openwiki-source-b20c951a81d630a7bb71e01e
    resource: repo://apps/backend/src/test-preload.ts
  - id: openwiki-source-57688eb46b04792ca7423b5e
    resource: repo://apps/desktop/electron/main/app-paths.test.ts
  - id: openwiki-source-4b70f331f2e90d5ca23cc156
    resource: repo://apps/desktop/electron/main/app-paths.ts
  - id: openwiki-source-b6f8c3a2eaea9bbe5cd881c7
    resource: repo://apps/desktop/local-runtime/engine-package.test.mjs
  - id: openwiki-source-d46b6d67704d2579454c23ae
    resource: repo://apps/desktop/local-runtime/engine-upgrade.test.mjs
  - id: openwiki-source-bd419873501c28f93dc23d21
    resource: repo://apps/desktop/package.json
  - id: openwiki-source-058c6d353f0ea079de04014b
    resource: repo://apps/desktop/scripts/chrome-extension.test.ts
  - id: openwiki-source-9e2a1fd67e3a0d8710cbbbd4
    resource: repo://apps/desktop/scripts/mexerica/README.md
  - id: openwiki-source-3bedc82ad147b3a7cc169c65
    resource: repo://apps/desktop/scripts/mexerica/smoke-cdp-client.test.mjs
  - id: openwiki-source-9c60f1b83f54b8798e7cbd11
    resource: repo://apps/desktop/scripts/mexerica/smoke-cdp.test.mjs
  - id: openwiki-source-c3a7d64c7c697529fa8c6c42
    resource: repo://apps/desktop/scripts/test-ui.mjs
  - id: openwiki-source-b2229ecd768c1f89caaaf3dc
    resource: repo://apps/extension/package.json
  - id: openwiki-source-e33b3ffc5d818087ed0a9921
    resource: repo://scripts/e2e/acp-fixture.mjs
  - id: openwiki-source-72f18282a2ed52472e922c5d
    resource: repo://scripts/e2e/browser-hand-back-scenarios.ts
  - id: openwiki-source-21146c3dcffd16a1d289a8a1
    resource: repo://scripts/e2e/computer-wait-replicas.ts
  - id: openwiki-source-eabd9b804e4f0f709619a8b9
    resource: repo://scripts/e2e/playwright.config.ts
  - id: openwiki-source-26532dc8fcec8092b6f348cf
    resource: repo://scripts/e2e/run-computer-wait.ts
  - id: openwiki-source-1e5adbb7a66e5a5cc0619ae9
    resource: repo://scripts/e2e/run-vault-entries.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Testing strategy

Every app has its own test runner, and CI runs only the suites a change can
affect (see [Repository tooling](../architecture/repository-layout-and-tooling.md#ci-workflow-set)).
When selected by changed paths, the required jobs in `mexerica-pr-checks.yml`
run backend unit tests and Desktop unit and component tests alongside typecheck
and lint. The separate optional `heavy-tests` job is not part of that verdict.
Repository tooling has its own Node tests (`bun run test` at the root).

| Area                    | Runner                               | Where                                                                                        |
| ----------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Backend                 | `bun test`                           | `apps/backend/src/**/*.test.ts`, `*.mongo.test.ts`                                           |
| Desktop                 | Node test runner with type stripping | `electron/**/*.test.ts`, `src/**/*.test.ts`, `scripts/*.test.ts`, `local-runtime/*.test.mjs` |
| Desktop components      | `bun test`, one process per file     | `pnpm test:ui` (`scripts/test-ui.mjs`)                                                       |
| Runtime image           | Node tests                           | `apps/runtime/test/`                                                                         |
| OpenAB                  | `cargo test`                         | inline `#[cfg(test)]` modules and `openab/tests/`                                            |
| CLI                     | `cargo test` + shell                 | `apps/cli/tests/`, `install.test.sh`                                                         |
| iOS                     | XCTest / XCUITest                    | `apps/ios/tests/`, `apps/ios/UITests/`                                                       |
| Android                 | JUnit, instrumentation               | `app/src/test`, `app/src/androidTest`                                                        |
| Dev and release scripts | Node test runner                     | `scripts/*.test.*`, `eslint-rules/*.test.mjs`                                                |
| End to end              | scenario harness                     | `scripts/e2e/`                                                                               |

## Backend

From `apps/backend`, run `bun test src/mexerica/agent-prompt/scenarios.test.ts`
to check [Bot base prompt](../backend/conversations-and-turns.md#bot-base-prompt)
assembly for ordinary chats, Bots, delegated tasks, Bots in channels and
automation runs. In the same directory, `roles.test.ts` checks role selection
and `unattended-turn.test.ts` covers automation turns with and without a
queued user message.
The suite uses an in-memory database, checks the core switch in both states
and enforces a size budget for ordinary chats. It verifies that the expected
instructions are present, not that a model follows them. The same suite also
loads 18 attack scenarios from `attack-scenarios.ts`, where text from outside
or from another person tries to divert a Bot, and requires each one to be
covered by the core prompt or the Engine. See the
[scenario guide](../../apps/backend/scripts/agent-eval/README.md).

A separate model-based ruler in the same folder runs the scenarios with and
without the core prompt and judges the replies. It needs model access and is
run on demand, not by the offline test.

`src/mexerica/mcp-assist/app-proof.test.ts` starts a separate app fixture
process to exercise [device-assisted MCP](../backend/mcp-server.md#device-assisted-access).
It checks a single confirmed response and cancellation across session and
replica changes, without requiring a live provider.

`session-consent.test.ts` exercises a separate test-only consent fixture.
One gesture covers at most twenty distinct, predefined reads in the same
session and turn. Use does not extend its lifetime. Changing context or
ending the turn cancels it. This is not enabled in the production catalog.

Run `bun run typecheck`, `bun run lint` and `bun test` in `apps/backend`.
The required job splits shared tests into four groups. Suites with conflicting
module mocks, app imports and `run-frames.test.ts` run separately. This job
does not exercise MongoDB integration tests or the Redis-only suite. MongoDB
integration tests need a replica set for transactions. The inherited `ci.yml`
describes additional jobs, not a guarantee that they ran for a particular PR.

## Chrome extension

In `apps/extension`, run `bun run typecheck`, `bun run test` and
`bun run build`. The [extension guide](../../apps/extension/README.md)
describes loading `dist/` unpacked. `bun run build:zip` creates a package;
it does not publish it. The backend bridge tests cover panel selection,
membership and cancellation on reconnect.

## Desktop

For the [Chrome profile integration](../desktop/local-runtime.md#chrome-profile),
`scripts/chrome-extension.test.ts` covers the extension and
`scripts/e2e/browser-hand-back-scenarios.ts` at the repository root checks
window identity when returning control of a tab.

For a trusted packaged build, run `pnpm smoke:desktop <target>` from
`apps/desktop` with Node 24 or Node 22 with native WebSocket support.
The [packaged smoke guide](../../apps/desktop/scripts/mexerica/README.md)
lists supported macOS bundles and disk images, Linux AppImages and Debian
packages, and the installed Windows executable (not the installer).
The smoke checks the temporary profile, reloads the packaged renderer,
checks version and platform IPC, then types and clears a test address
without submitting the sign-in form. `pnpm test` exercises the harness
with fixtures; it does not run the packaged application.

`pnpm test` runs Node's test runner over the main-process, renderer-logic and
local-runtime tests with `--experimental-strip-types` and module mocks. Some tests
only run on macOS (keychain, macOS paths), so check those on macOS before
packaging changes. **Guard tests** keep conventions from regressing, for example
`primitiveGuard.test.ts` (no raw `<select>` or restyled controls),
`toastErrorGuard.test.ts` (no toast built from a caught error) and
`app-paths.test.ts` (the userData import stays first). Component tests run each
file in its own `bun test` process (`scripts/test-ui.mjs`), discovered by name.
`pnpm test:ui` runs all matching files, lists failures together and exits
unsuccessfully if any file failed. CI can run it in parts with
`test-ui.mjs <part>/<parts>`, one part per machine, so each part gets its
own CPUs; a run without arguments covers every file.

### Embedded engine checks

In `apps/backend/src/mexerica/agent-prompt/`, `engine.test.ts` checks
[embedded prompt assembly](../backend/conversations-and-turns.md#embedded-bot-turns)
and fallback behavior. `scenarios.test.ts` requires each scenario to be
covered by the Engine or explicitly excluded with a reason.

The Desktop `local-runtime/engine-package.test.mjs` suite checks packaged
resources and integrity across targets. `engine-upgrade.test.mjs` checks
candidate ordering. Backend tests in `src/mexerica/engine/` cover disabled
servers, older clients, per-Bot switching, pending work and explicit recovery.
The same routes suite checks that a saved team model applies only to a new Bot
on its own connection, and leaves an existing conversation's explicit model
untouched. These fixtures do not substitute for testing an installed
application.

## Mobile

- **iOS**: run unit tests and UI tests separately. `tests/ui-evidence.sh`
  compares before and after builds (see [iOS](../clients/ios.md#tests)).
- **Android**: JVM tests, synthetic device fixture tests and opt-in live tests
  against a dedicated account (see [Android](../clients/android.md#tests)).

## End-to-end scenarios

`bun run e2e:computer-wait` exercises [offline computer waits](../backend/conversations-and-turns.md#waiting-for-an-offline-computer)
with Desktop, Redis Sentinel and a runtime stub that can drop an acknowledgement.
It also checks queue ordering across replicas.

`bun run e2e:vault-entries` exercises Desktop against a real backend, including
creation, search, reveal, clipboard clearing, editing, deletion and key rotation
after device removal. The walk also attaches a sample PNG to a document and
checks the saved copy. Desktop prints its profile path only under the test harness.

`bun run e2e` invokes Playwright via `scripts/e2e/playwright.config.ts`.
Choose a chain, e.g. `bun run e2e scripts/e2e/chains/1.ts`. The configuration
uses one worker and no retries. The harness drives Desktop against a backend
and uses `scripts/e2e/acp-fixture.mjs` for controlled agent replies. Check the
actual PR jobs before relying on this coverage.

## Related

- Running the full stack manually: [Local development stack](../operations/local-development.md).
