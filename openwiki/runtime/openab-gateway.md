---
type: component
title: OpenAB gateway
description: The vendored Rust OpenAB gateway that owns every Mexerica runtime — its crates and unified binary, the ACP-over-WebSocket server with bearer subprotocol auth, the agent session pool with persistence and session/load recovery, hung-prompt timeouts, the runtime console, allow-listed jobs, and the MCP facade.
tags: [runtime, openab, rust, acp, gateway]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-d583bfdc0dbc6309608a1202
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/antigravity-dispatcher.test.ts
  - id: openwiki-source-83b24dee0a9d9d60cd6e8fc3
    resource: repo://apps/cli/README.md
  - id: openwiki-source-43ded3425891edfd2c4b6a7e
    resource: repo://apps/runtime/openab/Cargo.toml
  - id: openwiki-source-e1c80946b9727f58d4dba088
    resource: repo://apps/runtime/openab/README.md
  - id: openwiki-source-a3eec0198ec94fd16e53333d
    resource: repo://apps/runtime/openab/crates/openab-core/src/acp/pool.rs
  - id: openwiki-source-c99bbf7bdf094e8bdc7e7d0b
    resource: repo://apps/runtime/openab/crates/openab-core/src/config.rs
  - id: openwiki-source-fc56311b442739c3ee8c129e
    resource: repo://apps/runtime/openab/crates/openab-core/src/http_client.rs
  - id: openwiki-source-a31d4d811808d17a6abaaca2
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/acp_server.rs
  - id: openwiki-source-baa54f1158730fbc3b9dfc8d
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_console.rs
  - id: openwiki-source-e8bce9560cfc870e54d46fa8
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/runtime_job.rs
  - id: openwiki-source-7429dd1c31bd8d9a1e52e0ba
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/http_client.rs
  - id: openwiki-source-f14a8f4f1f68e97488e6bcfc
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/http_client.rs
  - id: openwiki-source-27571cab5f7e7c878da0bf1a
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/lib.rs
  - id: openwiki-source-3608d6a7770366f6d32bfac8
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/mcp/facade.rs
  - id: openwiki-source-9115e84d8b793b426e1914eb
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/mcp/meta_tool.rs
  - id: openwiki-source-8729024f633c74dec4d62852
    resource: repo://apps/runtime/openab/crates/openab-mcp/src/mcp/output_cap.rs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# OpenAB gateway

`apps/runtime/openab` is the ACP gateway that runs in the runtime image and in
the Desktop/CLI local runtime. It is **vendored** from a fork of the upstream
openab project (MIT, see its `README.md` and `LICENSE`) at a pinned commit, and
keeps only the crates the shipped binary is built from. Mexerica builds it as one
binary with:

```sh
cargo build --release --locked --features unified
```

## Crates

`Cargo.toml` defines a workspace and the root `openab` binary:

| Crate                   | Role                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/openab-core`    | agent session pool and ACP client side (`acp/`: connection, pool, protocol, session state, session credentials, steering), configuration, chat adapters (Discord, Slack), cron and reminders, secrets, redaction, file store |
| `crates/openab-gateway` | HTTP/WebSocket server (axum) with adapters: the **ACP server** and the runtime operator surfaces (console, credentials, login, jobs, terminals, usage, session operations and snapshots), plus other chat gateways           |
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
Non-browser clients may use `Authorization: Bearer` instead. The Mexerica backend
uses the subprotocol form (see [ACP bridge](../backend/acp-runtime-bridge.md#connecting)).

Mexerica-specific extensions use the `_openab/` method namespace, for example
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

## Runtime console

`runtime_console.rs` handles first-run setup, console sessions, password changes,
the public URL and binding revocation. To join a server as a computer use the
[CLI](../clients/cli.md#sign-in), not a console pairing code.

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

The facade redacts `execute_capability` results before returning or saving
them. The default inline budget is 24,000 characters. Larger results show
the beginning and end, with a path to the full redacted output if saved.
If the serialized output exceeds 16 MiB or the write fails, only the
preview is available. The result keeps its original error flag.

`OPENAB_MCP_TOOL_OUTPUT_MAX_CHARS` sets the character budget. Zero disables
truncation, not redaction. `OPENAB_MCP_TOOL_OUTPUT_DIR` sets the base
directory for the `openab-tool-outputs` subdirectory. Cleanup runs
opportunistically, so files older than 24 hours may remain until a later
scan. This budget does not apply to `search_capabilities`.

The client meta-tool's `search_tools` action searches names and descriptions
across servers or within a selected server. All query terms must match,
regardless of case. Inspect the chosen tool with `describe_tool` before
calling it. Searching is discovery, not an authorization or execution.

OpenAB supplies bundled WebPKI roots to its HTTP clients, including the
standalone Android process. MCP transport does not follow redirects; OAuth's
request policy still decides which redirects are followed and caps discovery
responses at one MiB.

## Tests

Unit tests live beside the Rust sources and `apps/runtime/openab/tests` holds an
integration test for the TLS provider. Run `cargo test` in the gateway workspace;
the inherited `openab` job is not a substitute for local verification (see
[Repository tooling](../architecture/repository-layout-and-tooling.md#ci-workflow-set)).
