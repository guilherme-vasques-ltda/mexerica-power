---
type: component
title: OpenAB gateway
description: The vendored Rust OpenAB gateway that owns every Nuphos runtime — its crates and unified binary, the ACP-over-WebSocket server with bearer subprotocol auth, the agent session pool with persistence and session/load recovery, hung-prompt timeouts, the runtime console and pairing, allow-listed jobs, and the MCP facade.
tags: [runtime, openab, rust, acp, gateway]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-43ded3425891edfd2c4b6a7e
    resource: repo://apps/runtime/openab/Cargo.toml
  - id: openwiki-source-a3eec0198ec94fd16e53333d
    resource: repo://apps/runtime/openab/crates/openab-core/src/acp/pool.rs
  - id: openwiki-source-c99bbf7bdf094e8bdc7e7d0b
    resource: repo://apps/runtime/openab/crates/openab-core/src/config.rs
  - id: openwiki-source-a31d4d811808d17a6abaaca2
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/acp_server.rs
  - id: openwiki-source-baa54f1158730fbc3b9dfc8d
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_console.rs
  - id: openwiki-source-e8bce9560cfc870e54d46fa8
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_job.rs
  - id: openwiki-source-383090149e9df96ac2e441d2
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_pairing.rs
  - id: openwiki-source-27571cab5f7e7c878da0bf1a
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/lib.rs
  - id: openwiki-source-e1c80946b9727f58d4dba088
    resource: repo://apps/runtime/openab/README.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# OpenAB gateway

`apps/runtime/openab` is the ACP gateway that runs in the runtime image and in
the Desktop/CLI local runtime. It is **vendored** from a fork of the upstream
openab project (MIT, see its `README.md` and `LICENSE`) at a pinned commit, and
keeps only the crates the shipped binary is built from. Nuphos builds it as one
binary with:

```sh
cargo build --release --locked --features unified
```

## Crates

`Cargo.toml` defines a workspace and the root `openab` binary:

| Crate                   | Role                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/openab-core`    | agent session pool and ACP client side (`acp/`: connection, pool, protocol, session state, session credentials, steering), configuration, chat adapters (Discord, Slack), cron and reminders, secrets, redaction, file store |
| `crates/openab-gateway` | HTTP/WebSocket server (axum) with adapters: the **ACP server** and the runtime operator surfaces (console, pairing, credentials, login, jobs, terminals, usage, session operations and snapshots), plus other chat gateways  |
| `crates/openab-mcp`     | shared MCP runtime: outbound connections to downstream MCP servers and the inbound agent-facing MCP facade                                                                                                                   |
| root `src/`             | `main.rs`, the unified adapter glue, `ctl.rs`, and the MCP-over-ACP tunnel bridge that is the only place depending on both core and gateway                                                                                  |

The `unified` feature compiles every gateway adapter, including `acp`, into the
single binary.

## ACP server

`crates/openab-gateway/src/adapters/acp_server.rs` exposes OpenAB as an ACP
server over WebSocket at `GET /acp`. A client sends `initialize`, then
`session/new` (or `session/load`/`session/resume`) and `session/prompt`, and
receives streamed `session/update` notifications followed by the prompt response.
Internally prompts become gateway events dispatched through OpenAB's pipeline,
and replies are translated back into ACP notifications.

**Authentication** can ride the WebSocket subprotocol header, because browsers
cannot set an `Authorization` header on a WebSocket handshake: the client offers
`openab.bearer.<token>, acp.v1`; the server extracts the token and echoes
`acp.v1` so the handshake completes, keeping the token out of the URL.
Non-browser clients may use `Authorization: Bearer` instead. The Nuphos backend
uses the subprotocol form (see [ACP bridge](../backend/acp-runtime-bridge.md#connecting)).

Nuphos-specific extensions use the `_openab/` method namespace, for example
`_openab/session/prompt_accepted` (the runtime received a prompt) and
`_openab/runtime/job`.

## Session pool, persistence and recovery

`crates/openab-core/src/acp/pool.rs` manages one agent process per conversation
thread:

- It tracks **suspended** sessions (no live connection) and **persisted**
  resumable sessions (suspended plus active), so after a process restart any live
  thread is recovered with `session/load` instead of starting fresh.
- Create and resume work is serialised per thread so rapid same-thread requests
  cannot race into duplicate loads.
- Activity handles and captured process-group ids let hung-session detection
  evict and kill an agent without taking the connection lock.
- **Timeouts**: a prompt with no agent activity for `prompt_hard_timeout_secs`
  (default 30 minutes) is abandoned after a further `hung_grace_secs` (default
  120 s), with a liveness check every 30 s. The backend's own progress window
  sits just above this so OpenAB cancels first.
- `session_state.rs` owns the runtime's session facts (for example terminal
  activity reported inline on tool-call notifications by the Claude and Codex
  adapters); transports and clients only read this projection.
  `session_snapshot.rs` assembles the public session projection, including
  gateway waits such as pending permission decisions.
- `steering.rs` delivers a message to a running turn through the provider
  session without taking its prompt lock.

## Runtime console and pairing

- `runtime_console.rs` serves the operator console (`OPENAB_RUNTIME_CONSOLE`):
  first-run setup, password login, minting pairing codes, listing and revoking
  bindings, changing the password and the public URL. With no prior state the
  runtime is uninitialised, and setup is open only for a window after process
  start (`OPENAB_RUNTIME_SETUP_WINDOW_SECS`), then locked until a restart.
- `runtime_pairing.rs`: the console mints a short-lived, single-use code; the
  Nuphos backend presents it to `POST /_openab/pairing/exchange` and receives a
  binding's **transport and control keys**. `GET /_openab/bindings/self` and
  `POST /_openab/bindings/self/revoke` let the key holder check or end the
  binding. The backend stores those keys encrypted (see
  [Devices and runtimes](../backend/devices-and-runtimes.md)).
- `runtime_login.rs`, `runtime_credentials.rs`, `runtime_usage.rs` and
  `runtime_terminal.rs` drive agent sign-ins, per-session credentials, usage and
  terminals.

## Jobs

`runtime_job.rs` runs operator-requested **one-shot jobs** through
`_openab/runtime/job`. The image configures the allow-list in
`OPENAB_RUNTIME_JOBS`; a caller names a job and supplies stdin, never argv, and
gets capped stdout back. OpenAB stays provider-agnostic — what a job does is the
image's business (for example the dashboard `panel` job, see
[Runtime image](runtime-image.md)).

## MCP

`crates/openab-mcp` owns both directions of OpenAB's MCP support: an outbound
client to configured downstream MCP servers (layered config, OAuth/PKCE,
lazy connection, tool caching and filtering, argument validation, timeouts,
circuit breaker and secret redaction), and an inbound **facade** exposing exactly
`search_capabilities` and `execute_capability` over loopback Streamable HTTP. The
root binary's ACP tunnel (`src/acp_tunnel.rs`) forwards tool calls to MCP servers
attached through the ACP connection.

## Tests

Unit tests live beside the Rust sources and `apps/runtime/openab/tests` holds an
integration test for the TLS provider; CI runs the `openab` job when
anything under `apps/runtime/openab/**` changes (see
[Repository tooling](../architecture/repository-layout-and-tooling.md#ci-workflow-set)).
