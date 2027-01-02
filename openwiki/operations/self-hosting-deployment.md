---
type: operations
title: Self-hosting and deployment
description: How to run your own Mexerica — the minimal service set (MongoDB replica set, S3-compatible storage, one backend replica, an agent runtime), Docker Compose, Helm and Railway deployments, bootstrapping the first user and team with mexerica-admin, pointing clients at the backend, joining servers, and what is not available self-hosted.
tags: [operations, self-hosting, docker-compose, helm, railway, deployment]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T04:40:51.170Z
sources:
  - id: openwiki-source-6d54ab04c49a6ae3e5ed00f5
    resource: repo://apps/backend/bin/mexerica-admin
  - id: openwiki-source-5a9f133fa13f1ee2fffaf711
    resource: repo://apps/backend/bin/nuphos-admin
  - id: openwiki-source-faf9b23d544f7b940f16665f
    resource: repo://apps/backend/Dockerfile
  - id: openwiki-source-32bc83e3cba4f0ccefef47f4
    resource: repo://apps/backend/scripts/nuphos-admin.ts
  - id: openwiki-source-9cbadc6dcb63392414974201
    resource: repo://apps/backend/src/config.ts
  - id: openwiki-source-23537932f90430f90e5069aa
    resource: repo://apps/backend/src/config/bot-bridge.ts
  - id: openwiki-source-79e4c4aa6567892ab59d8480
    resource: repo://apps/backend/src/config/byos-integrations.ts
  - id: openwiki-source-bc009e279cb3178f13f46e4f
    resource: repo://apps/backend/src/config/files-place.ts
  - id: openwiki-source-1bbc2aedfd7b3c68e0ae8cd8
    resource: repo://apps/backend/src/config/meetings.ts
  - id: openwiki-source-9471657797dc5a48adaa85bb
    resource: repo://apps/backend/src/config/mexerica-ai-gateway.ts
  - id: openwiki-source-2dc6ca9ddc5e9d11c6bc7afc
    resource: repo://apps/backend/src/config/mexerica-berga-autopilot.ts
  - id: openwiki-source-5be6ada05c747a4b1dcd0f3e
    resource: repo://apps/backend/src/config/mexerica-gmail-review.ts
  - id: openwiki-source-285debd9e1273ddf4e5c523f
    resource: repo://apps/backend/src/config/mexerica-memory.ts
  - id: openwiki-source-0bfe0d42df0c2f65d778f043
    resource: repo://apps/backend/src/config/mexerica-skyberga.ts
  - id: openwiki-source-a5f6323474206982025c59f9
    resource: repo://apps/backend/src/config/mexerica-vault-entries.ts
  - id: openwiki-source-ad3c8569febff608c6143140
    resource: repo://apps/backend/src/lib/agent/trigger-service/read.ts
  - id: openwiki-source-c5b8396f84cef8ff839d2ad0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/meetings.ts
  - id: openwiki-source-a26fb62fef0fc53274e5e8be
    resource: repo://apps/backend/src/lib/meetings/notice.ts
  - id: openwiki-source-79ee89c23abda7fffbbdd004
    resource: repo://apps/backend/src/lib/meetings/voice-output.ts
  - id: openwiki-source-96a9a1a7f1a1f864d8afa4d3
    resource: repo://apps/backend/src/mexerica/agent-prompt/index.ts
  - id: openwiki-source-4da57cc5993592a854cd9fc3
    resource: repo://apps/backend/src/mexerica/composio-catalog-index.ts
  - id: openwiki-source-f4db49f4007a530e96493c45
    resource: repo://apps/backend/src/mexerica/computer-use/cua-guard.ts
  - id: openwiki-source-59d8f47367d99a56acdee063
    resource: repo://apps/backend/src/mexerica/daily-refresh.ts
  - id: openwiki-source-06cd8fc5d1ebe4a0b0fe30f4
    resource: repo://apps/backend/src/mexerica/follow-up-end.ts
  - id: openwiki-source-2593994bf77610b0cc9ca478
    resource: repo://apps/backend/src/mexerica/lean-tools.ts
  - id: openwiki-source-ba4f6469bddeb1486b57063e
    resource: repo://apps/backend/src/mexerica/projects/area-routes.ts
  - id: openwiki-source-b91d80aa7205515eb00c97f7
    resource: repo://apps/backend/src/mexerica/projects/capabilities.ts
  - id: openwiki-source-c890698005169e0b1ac33da9
    resource: repo://apps/backend/src/mexerica/skyberga/session-policy.test.ts
  - id: openwiki-source-18d80687d8039a672ed72f3f
    resource: repo://apps/backend/src/mexerica/vault-approval/approval.ts
  - id: openwiki-source-31707471c43ab84072495583
    resource: repo://apps/backend/src/mexerica/vault-restart/generation.ts
  - id: openwiki-source-4020b418e55c329bbc305685
    resource: repo://apps/backend/src/routes/tool-credits.ts
  - id: openwiki-source-8398e28ef118886d868a36aa
    resource: repo://apps/cli/src/shared.rs
  - id: openwiki-source-8a5dfc06a14bbd0d90a78922
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/README.md
  - id: openwiki-source-e5d71bc94f9bd1b7e8522396
    resource: repo://apps/desktop/src/mexerica/availability.ts
  - id: openwiki-source-278238be4f56653a5f1c422f
    resource: repo://apps/desktop/src/mexerica/meetings/RecallByokCard.tsx
  - id: openwiki-source-8fe5f4e896d7b38ab8973fa1
    resource: repo://apps/desktop/src/mexerica/projects/capabilities.ts
  - id: openwiki-source-60009d5ae27ad444cdb3baa7
    resource: repo://apps/desktop/src/mexerica/vault-entries/VaultEntries.tsx
  - id: openwiki-source-6d4ab0fc8f2abf77837bd0d8
    resource: repo://deploy/compose/README.md
  - id: openwiki-source-e90c01a336ac6b199c016e6b
    resource: repo://deploy/helm/README.md
  - id: openwiki-source-b91cc9a9e395ed2f7bee2b8d
    resource: repo://deploy/mexerica/backup/backup.sh
  - id: openwiki-source-36804fffab892e468fd6ab51
    resource: repo://deploy/mexerica/backup/lib.sh
  - id: openwiki-source-4c2c2c55296cd9c7fd482dbd
    resource: repo://deploy/mexerica/backup/restaurar.sh
  - id: openwiki-source-6f9e7d679ce15a2c9c685b12
    resource: repo://deploy/mexerica/backup/testes/arquivos-dos-bots.test.sh
  - id: openwiki-source-01c938e4055ddc2579bbd73c
    resource: repo://deploy/mexerica/docker-compose.override.yml
  - id: openwiki-source-be356e181b38160067d73766
    resource: repo://deploy/mexerica/env.exemplo
  - id: openwiki-source-502f218d23390c966904f648
    resource: repo://deploy/mexerica/README.md
  - id: openwiki-source-17b8000b91e4fbc4d5feb938
    resource: repo://deploy/railway/README.md
  - id: openwiki-source-67805057d6901175c74f9b78
    resource: repo://docs/mexerica/engine-desktop.md
  - id: openwiki-source-e073780f6d66e3d719abfb70
    resource: repo://scripts/mexerica/backend-image-smoke.sh
  - id: openwiki-source-95cfeea9cbda7d8e0c657428
    resource: repo://scripts/mexerica/receita-flags.sh
  - id: openwiki-source-6c28bebb92691ea8c8a3a2b7
    resource: repo://scripts/release-workflows.test.mjs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Self-hosting and deployment

A self-hosted Mexerica is one team per deployment, built from these services:

| Service                   | Purpose                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| **MongoDB**               | single-node replica set (`rs0`) — a replica set is required because the backend uses transactions        |
| **S3-compatible storage** | file transfer, attachments, skills; RustFS in the provided stacks                                        |
| **Backend**               | built from `apps/backend/Dockerfile`, **one replica**                                                    |
| **Runtime**               | at least one agent runtime, e.g. `ghcr.io/guilherme-vasques-ltda/mexerica-runtime:<version>-claude-code` |

There is no Redis in the self-hosted stacks, so the backend runs in
single-replica in-memory mode: cross-replica coordination (see
[Data model](../backend/data-model-and-persistence.md#redis)) is not needed, and
features that require it (for example the BullMQ trigger scheduler, or moving
agents between runtimes outside development) are unavailable or refuse.

## Docker Compose

`deploy/compose/` brings up the whole stack with one command:

```sh
cd deploy/compose
./init-env.sh                     # writes .env with generated secrets
docker compose up -d --build --wait --wait-timeout 600
```

- Services: `mongo` (8.0), `rustfs` (initialises buckets on boot), `backend`
  (built from `apps/backend/Dockerfile`) and `runtime`
  (`ghcr.io/guilherme-vasques-ltda/mexerica-runtime:${RUNTIME_TAG}`).
- Mongo sits only on the internal `data` network; the `runtime`, which executes
  agent code, is not on it.
- Defaults bind `127.0.0.1:3000` (backend), `:9000` (RustFS) and `:18180`
  (runtime console); change them in `.env`.
- The runtime starts unjoined without a join token. Once joined as a computer, it keeps its credential on the `runtime-home` volume.

- `bun run dev` reuses these service definitions with a dev override (see
  [Local development](local-development.md)); both stacks bind RustFS to port
  9000, so stop one before starting the other.

## Helm

`deploy/helm/nuphos/` installs onto Kubernetes 1.27+ (default StorageClass and an
Ingress controller): authenticated single-node MongoDB, RustFS, the released
backend and an optional Claude Code runtime, with network policies and an
optional set of extra objects (`templates/`). It needs two DNS names with TLS —
backend and storage — because presigned file URLs name the storage host
and Desktop and the runtime must reach it directly. For server enrollment follow the
[runtime guide](../../apps/runtime/README.md#connecting-it-to-mexerica).

## Railway

`deploy/railway/` holds Railway infrastructure-as-code templates in two
projects: `.railway/railway.ts` (backend, MongoDB replica set, RustFS with
volumes) and `.railway/runtime.ts` (one Claude Code runtime in a separate project,
whose initialisation drops root privileges). Secrets live in an `.env` that must
stay private and stable across redeploys. Smoke tests are in `smoke.py` and
`test.mjs`.

## First user and team

Build the backend image from the repository root with `apps/backend/Dockerfile`.
The final image needs `packages/skyberga/src` even when Skyberga is disabled:
the server loads the shared contract before deciding which routes to register.
Run `bash scripts/mexerica/backend-image-smoke.sh LOCAL_IMAGE` against a local
build to check startup imports and status route registration with the feature
off and on. This offline check does not exercise a live deployment.

The backend image ships the `mexerica-admin` operator tool
(`apps/backend/bin/mexerica-admin` → `scripts/nuphos-admin.ts`):

- `mexerica-admin bootstrap --email <email> --team <name>` creates the user and
  team and prints the team id, a sign-in code valid for 10 minutes and an
  `ATLAS_ADMIN_TEAM_ID=<id>` line (set it to enable `/admin` for that team).
  Running it again reuses the same user and team.
- `mexerica-admin sign-in-code --email <email>` prints a code for another person.
  Without an email provider (Resend key and sender) email sign-in is otherwise
  off; **Continue with email** works only while such a code is waiting.
- `mexerica-admin join-token --team <id> --label <name>` prints a one-time token to
  join a server as a computer; run the printed `mexerica agent --join -` on it (see
  [CLI](../clients/cli.md#mexerica-agent-running-local-runtimes)).

The Compose stack also sets `NUPHOS_DEV_EMAIL_OTP_LOG=true`, so sign-in codes are
written to the backend log instead of emailed (ignored when
`NODE_ENV=production`).

## Pointing clients at your backend

- **Desktop**: "Self-hosted? Set API endpoint" on the sign-in screen, or
  `NUPHOS_API_URL` at launch. Plain `http://localhost` is accepted. See
  [Desktop endpoint selection](../desktop/api-endpoint-and-sign-in.md).
- **iOS**: the same link on its sign-in screen.
- **Android**: **Server settings** on the welcome screen (HTTPS origin only).
- **CLI**: uses the endpoint saved by Desktop, or `NUPHOS_API_URL`.

Use the configured server’s sign-in options. Android cloud push is unavailable for a custom server; local notifications remain available.

## Configuration

`apps/backend/.env.example` documents every backend variable with a placeholder;
the backend reads them only through `src/config/` (see
[Backend bootstrap and configuration](../backend/server-bootstrap-and-config.md#configuration-rule)).
Connected cloud accounts federate to **your** deployment's identity — AWS
assume-role and GCP impersonation trust the self-hosted backend's OIDC issuer, not
the upstream service (see [Connected accounts](../backend/integrations-and-credentials.md#cloud-federation)).

## Not available self-hosted

Per the README: managed runtime provisioning, managed backups and the operational
tooling of the hosted service. Multiple teams in one instance is a hosted-product
feature; a self-hosted deployment serves one team.

For image versions and signature verification, see [Releases](releases.md).

## Mexerica deployment settings

### Follow-up notices

`MEXERICA_FOLLOW_UP_END_NOTE` defaults to `true` in the backend and Compose
overlay. Turning it off suppresses the conversation note, not the end date.

### Outside content notes

`MEXERICA_OUTSIDE_CONTENT_NOTES` defaults to `true` in the backend and
Compose overlay. Set it to `false` to omit the notes on external MCP
results and meeting transcript reads without changing the underlying data.

### Bot base prompt

`MEXERICA_AGENT_CORE_PROMPT` defaults to `true` in the backend and Compose
overlay. Set it to `false` to use the original localized base template
without changing individual Bot settings.

### Connector catalog index

The server offers the full Mexerica Plugins catalog from a stored copy, which it
reads again from the provider once a day. Until the first copy exists, the catalog
answers HTTP 503 while it is being prepared. Disabling the index keeps [paged search](../backend/integrations-and-credentials.md#connector-search-on-desktop)
available.

### Embedded engine availability

`MEXERICA_ENGINE_ENABLED` defaults to false. Enabling it advertises
`mexericaEngine: 1` and supported platforms. Desktop has a separate build
switch, enabled by default: setting a runtime environment variable cannot change an installed
build. Mobile catalog support and the CLI build feature are also off by
default. Return trial Bots to their prior connection before disabling the
server feature: existing embedded sessions will be refused, not migrated.
See [Desktop activation](../../docs/mexerica/engine-desktop.md#activation-is-separate-from-installation).

### Meeting settings

The Compose overlay forwards the meeting configuration to the backend,
including region, team access, duration and concurrency limits, transcription
and speech output. The recipe check requires blank examples for these
options but makes one exception: the overlay defaults
`MEETING_NEW_JOINS_PAUSED` to `true`. Set it to `false` to allow new joins
subject to the usual account and workspace checks. Without the overlay,
the backend treats an unset or blank value, `false` or `0` as unpaused.
Other nonempty values pause new joins, including typos. The example environment file sets `false`; its comment says the overlay default holds only while the variable is missing from `.env`.

Without `MEXERICA_BILLING_URL`, self-hosted deployments make no tool-credit
requests and Desktop hides the balance card. When configured, **Settings →
Billing** shows the workspace balance and usage by tool. Only a signed-in
team administrator can start checkout. The card also links to the option
to connect a team-owned meeting account.

Optional spoken replies use Google text-to-speech and the meeting provider's
audio output. The server supports a dedicated speech configuration. Output
voices cover the 21 meeting locales; this is independent of the transcription
language. For Traditional Mandarin, request `zh-TW` explicitly for transcription.

Meeting transcription defaults to multilingual recognition on one mixed
audio stream, with speaker identification. A call can specify its language.
Separate speaker streams are optional. See [spoken mentions](../backend/acp-runtime-bridge.md#meeting-participation).

An empty `RECALL_ALLOWED_TEAMS` list excludes all teams from the shared
server account. A team can instead connect its own Recall.ai account in
Desktop **Settings**, in the service keys section. Administrators can select a supported region,
test the connection or remove it. Other members see a read-only notice.
A rejected team connection is flagged, not silently replaced with the
server account. The defaults allow one concurrent Bot and 20
joins per team per day, with five-minute limits for the waiting room and
for nobody joining, and a two-hour call limit. Reaching the duration limit
triggers departure. These settings do not replace [individual approval](../backend/acp-runtime-bridge.md#meeting-participation).

### Own account plugins setting

`MEXERICA_COMPOSIO_CUSTOM_TOOLKITS` defaults to true in the backend example and
Compose overlay. Set it to false to stop listing plugins connected to an
account in the Mexerica Plugins catalog.

### Lean tool list for Codex and OpenCode

`MEXERICA_LEAN_TOOLS_CODEX` defaults to true in the backend and Compose overlay.
When enabled, Codex and OpenCode receive the tools most turns use in full. The
rest are reached through the same dispatcher Antigravity uses, so every tool
can still be found and run. Set it to false to send the full tool list again.

### Feature settings

`MEXERICA_SKYBERGA_ENABLED` defaults to true. Set it to false to disable
[Skyberga on macOS](../desktop/local-runtime.md#skyberga-on-macos).
Availability is separate from the saved account preference, starting a
session and consenting to actions or Live media.

`MEXERICA_GMAIL_REVIEW` defaults to false. The deployment overlay passes
the setting to the backend. Enabling it allows the
[Gmail review flow](../backend/integrations-and-credentials.md#gmail-review-before-sending)
without changing a pending proposal into an automatic send.

`MEXERICA_AI_GATEWAY_L2_PRUNE` defaults to false. The deployment overlay
passes it to the backend. It affects only eligible outgoing requests, not
stored conversations. See [gateway context budget](../backend/conversations-and-turns.md#gateway-context-budget).

`MEXERICA_CUA_ALLOWED_APPS` is optional. An empty list leaves app filtering
off. When configured, [Computer Use](../desktop/local-runtime.md#computer-use-permissions)
rejects whole-screen capture, JavaScript and unlisted apps. Computers that
do not advertise list enforcement cannot receive these requests.

`MEXERICA_VAULT_RESTART` and `MEXERICA_VAULT_APPROVAL_V2` default to false.
The first enables [starting over](../backend/data-model-and-persistence.md#starting-the-vault-again)
and advertises `vaultRestart: 1`. Both must be enabled for
`/mexerica-vault/capabilities` to advertise `vaultApproval: 2`.
These switches are independent of typed entries. See
[device confirmation](../backend/data-model-and-persistence.md#device-confirmation).

`MEXERICA_PROJECTS_AREA` defaults to true. When disabled, the server omits
the [project area](../backend/memory-and-skills.md#personal-project-groups)
capability and its routes return 404. Desktop keeps the page closed on older
servers that do not advertise it.

`MEXERICA_BERGA_AUTOPILOT_SCHEDULER` defaults to true. This permits the
[Berga scheduler](../architecture/system-overview.md#berga-stalled-tasks)
to run, but automatic checks remain off until a person opts in for a team.
Set the switch to false to prevent the backend from starting the timer.
The Mexerica deployment recipe and the backend both default
`MEXERICA_BERGA_AUTOPILOT_AUTO` to true. Set it to false to keep scheduled
checks to proposals, with no automatic replies. The value in your environment
file overrides the default, so check the effective configuration.
Enabling both switches does not replace individual consent.

For [development plugins](../backend/integrations-and-credentials.md#development-plugins),
the overlay forwards two comma-separated lists. `MEXERICA_CODING_PLUGIN_TEAMS`
restricts access to the listed teams; an empty list imposes no team restriction.
`MEXERICA_CODING_PLUGIN_DISABLED` disables individual services by ID. These
settings do not grant Bots access to a project. `scripts/mexerica/receita-flags.sh`
checks that both lists are present in the deployment recipe.

`MEXERICA_VAULT_ENTRIES` defaults to false. Enabling it exposes the
[typed entry API](../backend/data-model-and-persistence.md#typed-entries);
compatible Desktop clients then show the entry screens in Settings → Vault.
Legacy items are not migrated automatically.

Document attachments additionally require the Vault's own durable storage.
Configure either a directory on a persistent volume or a complete bucket
configuration. The bucket takes precedence. Without usable storage the server
does not advertise document support; it never falls back to Bot storage.

For local storage, the first Compose start creates the `vault-files` volume
even when typed entries are off. The directory initially belongs to root.
After that first start, follow the [deployment recipe](../../deploy/mexerica/README.md)
to transfer ownership to `bun` once and verify the backend can write there
before enabling the Vault.

The [encrypted backup recipe](../../deploy/mexerica/backup/README.md) includes
the local Vault document volume under `arquivos-cofre/` with per-file checksums.
It skips unfinished `.partial` files. Allow space for a full copy on each run:
the files are already encrypted and compress poorly. This volume copy does
not cover a separately configured object bucket. The disposable restore test
checks file contents, ownership and permissions for both Bot and Vault files.

Restore preview checks each volume archive in an isolated container without
mounting the destination or stopping the stack. The required image must
already be available locally. Before clearing any volume, restore checks the
archive checksums again. Directories, ownership and permissions are restored too.

`MEXERICA_CAPY_FILES` defaults to true; it lets a file a Capy captain delivers be saved to Drive.

`MEXERICA_WEB` defaults to false. The browser client runs only after its values in `.env` are filled in and `deploy/mexerica/web.compose.yml` is added to the stack.

Follow [the deployment recipe](../../deploy/mexerica/README.md) for the
Mexerica overlay. Compare `env.exemplo` with `docker-compose.override.yml`:
an option in the environment file only reaches the backend if it is passed
through. Check the backend configuration, default and client capability before
enabling a feature. Keep real values outside the repository.
