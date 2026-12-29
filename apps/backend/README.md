# Mexerica Backend

Bun + Hono API and WebSocket server for Mexerica (`Apache-2.0`). The package
name remains `nuphos-backend` as an inherited technical identifier (see
[`../../TRADEMARK.md`](../../TRADEMARK.md)); user-facing surfaces and docs use
**Mexerica**.

The backend manages accounts, teams, Bot conversations, runtime connections,
file transfers, integrations, and schedulers. `apps/whatsapp-bridge` is a
separate `GPL-3.0-only` process that communicates with the backend only over a
local Unix socket — never import bridge code into `apps/backend`.

## Architecture

- [`src/index.ts`](src/index.ts) — Server bootstrap: OpenTelemetry
  initialization, MongoDB connection and indexes, internal auth tokens,
  schedulers/sweepers, and graceful shutdown.
- [`src/index-app.ts`](src/index-app.ts) — Hono HTTP/WebSocket application
  mounting core routes (`src/routes/`), the generated OpenAPI specification
  (`src/generated/api/openapi.json`), and Mexerica-specific feature routes
  (`src/mexerica/`).
- [`src/config.ts`](src/config.ts) & `src/config/` — Single source of truth for
  backend configuration, composed from section modules built on the typed
  readers in [`src/config/env.ts`](src/config/env.ts).
- `scripts/` — Operational tooling including `scripts/nuphos-admin.ts`
  (packaged into the container as `/usr/local/bin/nuphos-admin`),
  `scripts/generate-api-schema.ts`, and `scripts/setup-local-database-key.ts`.
- [`Dockerfile`](Dockerfile) — Multi-stage `oven/bun:1.4.5-alpine` production
  image running as unprivileged `bun` user on port `3000`.

### Core Runtime Stack

- **HTTP / WebSockets / Validation:** Bun, Hono, `@hono/zod-validator`, Zod
- **Persistence & Storage:** MongoDB (replica set `rs0` for transactions),
  S3-compatible object storage (RustFS locally, Cloudflare R2 / S3 in
  production), optional Redis/Valkey via Sentinel (`ioredis`, `bullmq`)
- **Observability & Auth:** OpenTelemetry (`@opentelemetry/*`), WebAuthn
  (`@simplewebauthn/server`), JWT / Email OTP / OIDC / Google OAuth

## Prerequisites and Local Development

- [Bun](https://bun.sh) matching [`.bun-version`](../../.bun-version)
- MongoDB (single-node replica set `rs0`) and S3-compatible storage (RustFS)
- Optional Redis Sentinel for cron triggers, background thread queues, and audit
  journal sealing

For the full local development loop (Docker stack + backend with hot reload +
OpenAB runtime + Electron Desktop), run from the repository root:

```bash
bun run dev
```

To run the backend standalone for API-only work:

```bash
cd apps/backend
bun install
cp .env.example .env   # fill required local secrets
bun run dev
```

## Environment Variables and Config Sync

`MEXERICA_GESTAO_PAGES_ENABLED` defaults to `false`. It offers Pages in Gestão only to the
designated moderation owner after enabling People and configuring the Pages gateway. It is
independent of publication review. Update the Pages database, Worker and gateway for independent
suspension sources before enabling it; disabling it does not lift any suspension.

Set `MEXERICA_PROJECT_DECISION_WRITES=false` to disable previews and
confirmations for new project decisions and revisions, including confirmations
of previews that were already open. Current decisions and history remain
readable while `MEXERICA_PROJECT_NOTES=true`. Both settings default to `true`.

All backend environment variables are cataloged in [`.env.example`](.env.example)
and read exclusively through [`src/config.ts`](src/config.ts) and the typed
helpers in [`src/config/env.ts`](src/config/env.ts) (`required()`, `optional()`,
`optionalList()`, `boundedInt()`, `boundedFloat()`, `bool()`).

[`src/config.env-sync.test.ts`](src/config.env-sync.test.ts) enforces two
invariants in tests and CI:

1. Every configurable key read under `src/config/` must be documented in
   [`.env.example`](.env.example) (and `.env.example` must not contain stale
   keys), except platform-injected variables listed in `INFRA_ALLOWLIST`
   (`HOSTNAME`, `TMPDIR`, `POD_NAMESPACE`, `NODE_NAME`, `GIT_SHA`,
   `ATLAS_BACKEND_VERSION`, `TERMINATION_GRACE_SECONDS`).
2. Production code under `src/` and `scripts/` must not access `process.env` or
   `Bun.env` directly outside `src/config/` (and explicit audited allowlists).

Inherited technical environment variable names (`NUPHOS_*`, `ATLAS_*`,
`OPENAB_*`) are preserved intentionally for compatibility — do not rename them.

## Common Commands

Run from `apps/backend`:

```bash
bun install                                # install locked dependencies
bun run typecheck                          # TypeScript typecheck (tsc --noEmit)
bun run lint                               # type-aware ESLint
bun test                                   # run unit & integration tests
bun test src/config.env-sync.test.ts       # verify .env.example <-> config sync
bun run check:api                          # verify OpenAPI spec is up to date
bun run generate:api                       # regenerate OpenAPI spec
bun run setup:database-key                 # initialize local DB encryption key
bun run build                              # production bundle
bun run start                              # start production server
```

## Self-Hosting and Deployment

- **Local / minimal Docker Compose stack:**
  [`deploy/compose/README.md`](../../deploy/compose/README.md)
- **Ubuntu rootless Podman + Cloudflare Tunnel (PT-BR):**
  [`deploy/mexerica/README.md`](../../deploy/mexerica/README.md)
- **Kubernetes Helm chart:**
  [`deploy/helm/README.md`](../../deploy/helm/README.md)
- **Railway IaC templates:**
  [`deploy/railway/README.md`](../../deploy/railway/README.md)
- **Contributing & PR verification:**
  [`CONTRIBUTING.md`](../../CONTRIBUTING.md)
