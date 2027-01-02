---
type: operations
title: Local development stack
description: How `bun run dev` brings up Mexerica locally — a shared Docker Compose data plane (MongoDB, RustFS, runtime), a hot-reloading backend, the local agent bundle and an isolated Electron Desktop per checkout — with per-instance ports, profiles, sign-ins and logs, a terminal dashboard, tunnels for remote sandboxes, and the dev-stack commands.
tags: [operations, development, docker-compose, dev-stack, worktrees]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T04:14:25.309Z
sources:
  - id: openwiki-source-6ff471e749aeb60047be0c4b
    resource: repo://.githooks/mexerica/pre-push
  - id: openwiki-source-89587f50d838d790eec5d484
    resource: repo://deploy/compose/docker-compose.dev.yml
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-63ef0102c556a000b9b6def7
    resource: repo://scripts/before-push.mjs
  - id: openwiki-source-9d13d3bdf3aeb3b004289008
    resource: repo://scripts/check-changed.mjs
  - id: openwiki-source-b9bee0a5b4c346a45e20be17
    resource: repo://scripts/check-layer-imports.mjs
  - id: openwiki-source-f0edebba50a6337f12a6a314
    resource: repo://scripts/check-path-case.mjs
  - id: openwiki-source-5e0eae69700fe7f32ec9dd9a
    resource: repo://scripts/dev-backend.ts
  - id: openwiki-source-7aed29c655868472d0c4cc07
    resource: repo://scripts/dev-desktop.ts
  - id: openwiki-source-98fb1c151c512f8b51cdaaa3
    resource: repo://scripts/dev-instance.ts
  - id: openwiki-source-eaf1b8ffff0aedd87f513100
    resource: repo://scripts/dev-ports.ts
  - id: openwiki-source-6594e34bf517a4d41e62fde9
    resource: repo://scripts/dev-stack-cli.ts
  - id: openwiki-source-01be01b02140d853f2a2ce26
    resource: repo://scripts/dev-stack.ts
  - id: openwiki-source-f85c7035d7732b6903410177
    resource: repo://scripts/dev-tunnel.ts
  - id: openwiki-source-c781c6131274697ff120e65d
    resource: repo://scripts/dev.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Local development stack

The only supported dev loop is `bun run dev` from the repository root
(`scripts/dev.ts`). Do not start Desktop on its own or use the web-only Vite
server as the main loop — the launcher configures the backend URL, profile and
sign-in that Desktop needs.

Prerequisites (README): Bun for the backend, Node.js 24 and pnpm 10 for Desktop,
`jq` for the root tests, Docker with Compose v2.24+ for the local stack, and
Rust for the local runtime (OpenAB is built from `apps/runtime/openab`). The
launcher generates the stack secrets itself, so `openssl` is not needed.

## What it starts

<!-- openwiki: mermaid parse failed and this diagram was converted to a text fence so it does not break rendering. Fix the diagram source and restore the mermaid fence. Parser error: Heuristic: an unescaped angle bracket inside a label breaks rendering; rephrase the label. -->

```text
flowchart TB
  subgraph Shared["Shared by every checkout (docker compose project nuphos-dev)"]
    M[(MongoDB)]
    S[(RustFS S3)]
    RT[runtime container]
  end
  subgraph Inst["Per checkout / instance"]
    BE[backend<br/>bun --hot on host]
    LA[local agent bundle<br/>openab + adapters]
    D[Electron Desktop<br/>Vite + CDP port]
  end
  BE --> M
  BE --> S
  BE --> RT
  D --> BE
  LA -. tunnel .-> BE
```

- **Data plane** (`scripts/dev-stack.ts`, `dev-compose.ts`): `deploy/compose`'s
  `mongo`, `rustfs` and `runtime` services, layered with
  `deploy/compose/docker-compose.dev.yml` (project `nuphos-dev`; Mongo published
  on `127.0.0.1:${MONGO_PORT:-27117}`; the runtime can reach the host through
  `host.docker.internal`). The stack is **shared by all worktrees** and left
  running on quit; `bun run dev:reset` wipes it.
- **Backend** (`dev-backend.ts`): runs on the host with hot reload, spawned in
  its own process group, with its log parsed into the dashboard. If a parallel
  worktree takes its port between probe and bind, it retries on a fresh port.
  The dev stack has no Redis, so the backend runs as a single replica.
- **Local agent** (`dev-local-agent.ts`): stages the Desktop local runtime
  bundle with `apps/desktop/local-runtime/prepare.mjs` when this checkout has
  not yet staged it for the machine (`NUPHOS_OPENAB_BINARY` supplies a prebuilt
  OpenAB).
- **Desktop** (`dev-desktop.ts`): Electron with Vite, launched with
  `MEXERICA_API_URL` (and the older `NUPHOS_API_URL`) pointing at the local
  backend (see
  [Desktop endpoint selection](../desktop/api-endpoint-and-sign-in.md)) and a
  DevTools (CDP) port.
- **Tunnel** (`dev-tunnel.ts`): remote agent sandboxes fetch credentials from
  the backend by URL, so a local backend needs a public URL or sandbox-side
  setup would silently reach production. The launcher prefers the machine's
  stable named tunnel and falls back to a per-run quick tunnel.

The terminal dashboard (`dev-dashboard.ts`) shows one row per service, flags
stalls even when a hung service prints nothing, and takes keys: `r` restarts,
`q` opens the quit menu (stop processes only, or also stop/remove the compose
stack), Ctrl-C quits. Every exit path kills the process groups it started.

## Parallel instances

Every clone or worktree can run `bun run dev` at the same time:

- The **instance name** is the checkout's directory name or
  `NUPHOS_DEV_INSTANCE`. One launcher per name is enforced by a lease — a
  loopback listener the OS releases on exit, so a crash never leaves a stale
  lock (`dev-instance.ts`).
- **Ports** for the backend, Vite and CDP are claimed per instance. Probing
  alone would let two worktrees pick the same port, so an exclusive-create lock
  file reserves a port immediately and stale locks are stolen (`dev-ports.ts`).
- **Desktop profile**: `Mexerica Dev (<name> local)`; **sign-in**:
  `~/.config/mexerica/cli.dev.<name>.yaml`; **logs**:
  `$TMPDIR/mexerica-dev-logs/<name>/`. Each instance signs in once; the backend
  prints the email code in the dashboard.
- **Shared secrets** for the compose stack live in
  `~/.config/mexerica/dev-stack.env`. The first run copies the main checkout's
  `deploy/compose/.env` and takes the S3 keys from a running stack; if the file
  and the running stack disagree, the launcher stops rather than recreating the
  stack under other instances.

Each instance writes a record (owner-only directory, atomic writes) that
`bun run dev:instances` lists with state, ports, disk usage and worktree;
`bun run dev:instances rm <name>` stops that instance and deletes its profile,
sign-in, logs and clean worktree, leaving the shared stack and worktrees with
uncommitted changes alone. An e2e harness must attach to the CDP port
`dev:instances` lists, never a fixed one.

## Commands

After adding or renaming files, run `bun run check:path-case` at the root to
catch
[path collisions](../architecture/repository-layout-and-tooling.md#path-collisions).

Run `bun run check:layers` from the repository root to check
[cross-layer imports](../architecture/repository-layout-and-tooling.md#layer-imports)
without starting the development stack.

`bun run check:changed --fix` runs only the lint, type, format and guard steps
that the current change can break. `bun install` at the root turns on a git
pre-push hook that runs the same checks on what is being pushed; to push without
it, give a reason in `MEXERICA_SKIP_PUSH_CHECK`.

From the root `package.json` (`scripts/dev-stack-cli.ts`):

| Command                             | Purpose                               |
| ----------------------------------- | ------------------------------------- |
| `bun run dev`                       | start everything for this checkout    |
| `bun run dev:stop`                  | stop the shared stack (volumes kept)  |
| `bun run dev:reset`                 | wipe the shared stack and its volumes |
| `bun run dev:logs [service]`        | follow compose logs                   |
| `bun run dev:ps`                    | list stack containers                 |
| `bun run dev:login`                 | sign the dev runtime in               |
| `bun run dev:join <token> <port>`   | join a runtime to the shared stack    |
| `bun run dev:instances [rm <name>]` | list or remove instances              |

The launcher scripts have their own tests (`scripts/dev-*.test.ts`) run by the
root `bun run test` and the inherited development scripts job. For the scripted
end-to-end suite that starts its own isolated stack, see
[Testing strategy](../testing/testing-strategy.md).
