---
type: operations
title: Self-hosting and deployment
description: How to run your own Nuphos — the minimal service set (MongoDB replica set, S3-compatible storage, one backend replica, an agent runtime), Docker Compose, Helm and Railway deployments, bootstrapping the first user and team with nuphos-admin, pointing clients at the backend, joining servers, and what is not available self-hosted.
tags: [operations, self-hosting, docker-compose, helm, railway, deployment]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-5a9f133fa13f1ee2fffaf711
    resource: repo://apps/backend/bin/nuphos-admin
  - id: openwiki-source-faf9b23d544f7b940f16665f
    resource: repo://apps/backend/Dockerfile
  - id: openwiki-source-6d4ab0fc8f2abf77837bd0d8
    resource: repo://deploy/compose/README.md
  - id: openwiki-source-e90c01a336ac6b199c016e6b
    resource: repo://deploy/helm/README.md
  - id: openwiki-source-17b8000b91e4fbc4d5feb938
    resource: repo://deploy/railway/README.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Self-hosting and deployment

A self-hosted Nuphos is one team per deployment, built from these services:

| Service                   | Purpose                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **MongoDB**               | single-node replica set (`rs0`) — a replica set is required because the backend uses transactions                |
| **S3-compatible storage** | file transfer, attachments, skills; RustFS in the provided stacks                                                |
| **Backend**               | the released image `ghcr.io/nuphos/backend:<version>` (or built from `apps/backend/Dockerfile`), **one replica** |
| **Runtime**               | at least one agent runtime, e.g. `ghcr.io/nuphos/runtime:<version>-claude-code`                                  |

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
  (`ghcr.io/nuphos/runtime:${RUNTIME_TAG}`).
- Mongo sits only on the internal `data` network; the `runtime`, which executes
  agent code, is not on it.
- Defaults bind `127.0.0.1:3000` (backend), `:9000` (RustFS) and `:18180`
  (runtime console); change them in `.env`.
- The runtime connects like any self-hosted agent: its console issues a
  single-use pairing code for the team, and the runtime signs in to Claude itself,
  once, keeping the login on its `runtime-home` volume.
- `bun run dev` reuses these service definitions with a dev override (see
  [Local development](local-development.md)); both stacks bind RustFS to port
  9000, so stop one before starting the other.

## Helm

`deploy/helm/nuphos/` installs onto Kubernetes 1.27+ (default StorageClass and an
Ingress controller): authenticated single-node MongoDB, RustFS, the released
backend and an optional Claude Code runtime, with network policies and an
optional set of extra objects (`templates/`). It needs three DNS names with TLS —
backend, storage and runtime — because presigned file URLs name the storage host
and Desktop and the runtime must reach it directly. The install notes print the
next steps: set the API endpoint in Desktop, read the runtime console password
from its Secret, set the runtime's public URL to `wss://<runtime-host>/acp`, pair
it with the team and sign in to Claude.

## Railway

`deploy/railway/` holds Railway infrastructure-as-code templates in two
projects: `.railway/railway.ts` (backend, MongoDB replica set, RustFS with
volumes) and `.railway/runtime.ts` (one Claude Code runtime in a separate project,
whose initialisation drops root privileges). Secrets live in an `.env` that must
stay private and stable across redeploys. Smoke tests are in `smoke.py` and
`test.mjs`.

## First user and team

The backend image ships the `nuphos-admin` operator tool
(`apps/backend/bin/nuphos-admin` → `scripts/nuphos-admin.ts`):

- `nuphos-admin bootstrap --email <email> --team <name>` creates the user and
  team and prints the team id, a sign-in code valid for 10 minutes and an
  `ATLAS_ADMIN_TEAM_ID=<id>` line (set it to enable `/admin` for that team).
  Running it again reuses the same user and team.
- `nuphos-admin sign-in-code --email <email>` prints a code for another person.
  Without an email provider (Resend key and sender) email sign-in is otherwise
  off; **Continue with email** works only while such a code is waiting.
- `nuphos-admin join-token --team <id> --label <name>` prints a one-time token to
  join a server as a computer; run the printed `nuphos agent --join -` on it (see
  [CLI](../clients/cli.md#nuphos-agent-running-local-runtimes)).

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

Email sign-in works against any backend; Google sign-in goes through the
nuphos.ai web page and only works against Nuphos Cloud. A self-hosted session
gets no cloud push notifications on Android, only local ones.

## Configuration

`apps/backend/.env.example` documents every backend variable with a placeholder;
the backend reads them only through `src/config/` (see
[Backend bootstrap and configuration](../backend/server-bootstrap-and-config.md#configuration-rule)).
Connected cloud accounts federate to **your** deployment's identity — AWS
assume-role and GCP impersonation trust the self-hosted backend's OIDC issuer, not
nuphos.ai (see [Connected accounts](../backend/integrations-and-credentials.md#cloud-federation)).

## Not available self-hosted

Per the README: managed runtime provisioning, managed backups and the operational
tooling of the hosted service. Multiple teams in one instance is a hosted-product
feature; a self-hosted deployment serves one team.

For image versions and signature verification, see [Releases](releases.md).
