---
type: component
title: Runtime container image and agent adapters
description: What the Mexerica runtime image contains and how it works — the OpenAB gateway layer, one agent CLI per image with its ACP adapter or the acp-shim, SHA-pinned build-time adapter patches, login programs, runtime-start, per-conversation homes, credential refresh, the MCP HTTP bridge, skills sync, lazy pinned CLI tools, connecting a runtime to teams, and the files shared with the Desktop local runtime.
tags: [runtime, docker, acp, adapters, claude-code, codex]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:08:41.733Z
sources:
  - id: openwiki-source-c72247bbaea673b3dd5dc93a
    resource: repo://apps/backend/src/lib/agent/builtin-skills/skills/tailnet-ssh/scripts/connect.sh
  - id: openwiki-source-100ef657b6302a1f5111814e
    resource: repo://apps/backend/src/lib/agent/builtin-skills/skills/tailnet-ssh/scripts/disconnect.sh
  - id: openwiki-source-8137a22433c7d53f68ce0557
    resource: repo://apps/backend/src/lib/agent/builtin-skills/skills/tailnet-ssh/scripts/sock-path.sh
  - id: openwiki-source-e5369ad460c69ff24412dd72
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-cua-approval.ts
  - id: openwiki-source-e824a34d7041338b89c22485
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-cua.ts
  - id: openwiki-source-08b3ebfa85809dae54740231
    resource: repo://apps/backend/src/mexerica/computer-access/own-folder.ts
  - id: openwiki-source-3feaa6129f28fefa77417cca
    resource: repo://apps/backend/src/mexerica/computer-access/shared-terminal.ts
  - id: openwiki-source-83b24dee0a9d9d60cd6e8fc3
    resource: repo://apps/cli/README.md
  - id: openwiki-source-c471998757a607047aa18941
    resource: repo://apps/desktop/electron/main/local-runtime/agent-login.test.ts
  - id: openwiki-source-7c6b8427f7535b1794b3c276
    resource: repo://apps/runtime/image/acp-shim.mjs
  - id: openwiki-source-d12a16afa9f9481c9015f24e
    resource: repo://apps/runtime/image/cmd-shell.mjs
  - id: openwiki-source-5815e161116864777e2ad052
    resource: repo://apps/runtime/image/Dockerfile
  - id: openwiki-source-ffb476bdd188f2d953211813
    resource: repo://apps/runtime/image/mcp-http-bridge.mjs
  - id: openwiki-source-f40ecd2ec35eccc3eaa7a000
    resource: repo://apps/runtime/image/mexerica/opencode-shell.mjs
  - id: openwiki-source-e0a9118e0b1fe8a711583eef
    resource: repo://apps/runtime/image/mexerica/own-folder.mjs
  - id: openwiki-source-4a5305cc3324337d0f540c4e
    resource: repo://apps/runtime/image/mexerica/voice-turn-profile.mjs
  - id: openwiki-source-a10f3ec99afbde7dffcd0b70
    resource: repo://apps/runtime/image/opencode-session.mjs
  - id: openwiki-source-f83635332bef27f4c98e11f6
    resource: repo://apps/runtime/image/runtime-guard.sh
  - id: openwiki-source-5d7e554be7c108fda8ee2f53
    resource: repo://apps/runtime/image/session-home.mjs
  - id: openwiki-source-84516e859349142c7f3a6bad
    resource: repo://apps/runtime/README.md
  - id: openwiki-source-1cdcfd3cdff5c49870e26387
    resource: repo://apps/runtime/test/cmd-shell.test.mjs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Runtime container image and agent adapters

A Mexerica runtime is a long-lived container with **one coding agent** inside it,
reachable over ACP. The backend does not run agents; it opens ACP sessions
against runtimes (see [ACP bridge](../backend/acp-runtime-bridge.md)). This page
covers `apps/runtime/image/` and the image built from it; the gateway itself is
described in [OpenAB gateway](openab-gateway.md). New images are published to
`ghcr.io/guilherme-vasques-ltda/mexerica-runtime`.

## Layers

1. **OpenAB gateway** — the process that owns the container: accepts ACP over the
   network, supervises the agent and keeps sessions alive across agent restarts.
   A short start script prepares the container and then `exec`s OpenAB.
2. **The agent CLI and its ACP adapter** — exactly one copy each per image:
   - Claude Code: `@agentclientprotocol/claude-agent-acp` with the Claude Code CLI
     bundled in the Claude Agent SDK;
   - Codex: `@openai/codex` with `@agentclientprotocol/codex-acp`;
   - Grok Build, Antigravity, OpenCode, Hermes Agent and DeepSeek Harness speak
     ACP natively and run behind **`acp-shim.mjs`** instead of an adapter. The
     proprietary ones are not baked in: the pinned build installs on first use,
     started in the background at boot.
3. **The Mexerica toolset layer** — patches, helper programs and the command-line
   tools an agent is expected to reach for.

`openab-config.<provider>.toml` files are the gateway configs per provider;
`OPENAB_AGENT_COMMAND` names the patched adapter. Everything runs as uid/gid 1000
(`node`) with all capabilities dropped; nothing needs root at runtime.

## The toolset layer

| Piece                                                           | Role                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| adapter patches (`claude-agent-acp/`, `codex-acp/`)             | applied at build time, each pinning the SHA-256 of the upstream bundle it edits, so an adapter upgrade fails the build until the patch is re-reviewed; they publish session state, bridge HTTP MCP servers and, for Codex, add per-session instructions, environment and steering |
| `runtime-start.sh` → `nuphos-runtime-start`                     | entrypoint: derives the operator key from a password in the environment, points the console at older password files, lays out `/workspace` like a provisioned pod, then becomes OpenAB                                                                                            |
| `runtime-defaults.mjs`                                          | applies model, reasoning effort and fast-mode defaults to new sessions; also triggers per-session skill sync on self-hosted runtimes                                                                                                                                              |
| `session-home.mjs`                                              | gives each conversation its own CLI home                                                                                                                                                                                                                                          |
| `runtime-guard.sh`                                              | sourced via `BASH_ENV`; refreshes per-turn credentials into every shell                                                                                                                                                                                                           |
| `mcp-http-bridge.mjs`                                           | stdio MCP server relaying to a Mexerica HTTP MCP endpoint                                                                                                                                                                                                                         |
| `acp-shim.mjs`                                                  | Mexerica layer for natively-ACP agents (see below)                                                                                                                                                                                                                                |
| `*-login.mjs`                                                   | drive each agent's own sign-in (Claude, Codex, Grok, Antigravity, OpenCode, Hermes, DSH, Pi, Cursor, CodeBuddy) and report URLs/codes back                                                                                                                                        |
| `panel-job.mjs`                                                 | the `panel` job OpenAB runs for dashboard panels                                                                                                                                                                                                                                  |
| `sync-skills.sh` → `nuphos-sync-skills`                         | fetches the team's skill bundle and swaps it in atomically                                                                                                                                                                                                                        |
| `seed-codex-auth.sh`                                            | seeds Codex credentials from a mounted secret, once per revision                                                                                                                                                                                                                  |
| `reply-images*.mjs`, `native-question.mjs`, `process-death.mjs` | reply image streaming, native questions, agent process death reporting                                                                                                                                                                                                            |

### Per-conversation homes

`session-home.mjs` isolates configuration, not security: sessions still run as the
same OS user. The home is derived from a **hash of the conversation id** (not the
ACP process or turn id), so load, resume and token refresh keep the same home and
metadata cannot supply a filesystem path. A teammate's turns in someone else's
conversation (`NUPHOS_SESSION_ACTOR`) get their own home so neither side picks up
the other's CLI logins. It never mutates `process.env` or copies ambient
credentials.

On a stock cloud computer, the Agent of a person who does not manage it is held
to a folder of that person (`mexerica/own-folder.mjs`). The server names the
person with `MEXERICA_OWN_FOLDER` and the computer makes the folder; one the
request asks for is never used. Only OpenCode and Pi can start this way, and the
server refuses any other agent there. The computer's own CLI starts the agent
confined to the folder, and with no such CLI the agent does not start. Such an
agent gets a conversation home separate from the one without the limit. The CLI
guide lists kernel 6.2 or newer for this (Ubuntu 24.04 or Debian 13); on
Debian 12 these Agents do not start.

### Credentials and MCP

The conversation token in the spawn-time environment expires, so OpenAB rewrites
the current one into `OPENAB_CREDENTIALS_DIR` every turn and deletes a revoked one.
`runtime-guard.sh`, sourced by every non-interactive bash, re-reads it (a missing
file unsets the stale value). `mcp-http-bridge.mjs` forwards each JSON-RPC message
to one Mexerica MCP endpoint in JSON-response mode, authorising every request with
that same current token and sending none when it was revoked; it sets no timeouts
because decision waits can hold a tool call open for many minutes. This is how the
`credentials` and `nuphos-tools` surfaces reach the agent (see
[MCP endpoints](../backend/mcp-server.md)).

### acp-shim

The runtime and Desktop share `cmd-shell.mjs` for launching agent commands.
On Windows, the final path component determines whether the target is a
`.cmd` or `.bat` launcher. Batch arguments use Windows shell quoting;
ordinary executables retain direct argument passing. Desktop installation,
updates and login use the same distinction.

For Grok Build, Antigravity, OpenCode, Hermes and DeepSeek Harness, the shim
respawns the agent with the conversation's environment and CLI home, syncs skills,
applies runtime defaults, bridges MCP credentials and hands over Mexerica's
instructions (Grok via `_meta.rules`, others ahead of the first prompt after each
session opens). Agent-specific behaviour includes a Hermes profile per
conversation and actor, and turning DSH's missing `session/load` into
`session/resume`.

### Session restoration diagnostics

Native `session/load` and `session/resume` write a bounded, mode-0600
`session-restore.json` snapshot (keeping the previous one) in the conversation's
CLI home and emit `agent.session.restore` records on stderr.

### Command-line tools

The image ships only what every turn uses: `git`, `gh`, `jq`, `ripgrep`, `curl`,
`python3`, `kubectl` and `zeabur`. Every other tool (AWS CLI, Google Cloud CLI,
mongosh, PostgreSQL and MariaDB clients, other cloud CLIs, Helm, Tailscale, a
C/C++ toolchain) is a small shim on `PATH` that installs the release pinned with
URL and SHA-256 in `image/tools/manifest.json` on first use (mismatches are
discarded), under `/home/node/.nuphos-runtime/tools`. Concurrent first calls share
a per-tool lock. `nuphos-tools list | install` manages them.

### What is not in the image

No credentials and no prompts: the system prompt, MCP servers, skills and per-turn
credentials are delivered by the backend over ACP or fetched at startup, so one
image serves every workspace.

### OpenCode tool requests

The OpenCode shell policy sets a minimum MCP request timeout of 180 seconds,
preserving longer settings so an [approval card](../backend/conversations-and-turns.md#auto-mode)
can finish before the tool request expires. This does not extend the approval
window or authorize an unanswered command.

The built-in private network SSH skill uses a short per-session socket path,
so a long session home path does not prevent the local daemon from starting.

### Voice turn profile

The Claude Code adapter profile in `mexerica/voice-turn-profile.mjs` is
designed for a fresh session, not a resume or fork. It keeps the Bot's
tools and MCP servers but does not inherit project settings, hooks or
standing approvals. The adapter supplies a fixed set of options. Each
permission answer applies to one call only. Other sessions are unaffected.

The profile and its tests do not enable live execution by themselves.

## Building

Two builds in order: the **base** image builds OpenAB from `openab/`, and the
**runtime** image takes only the `openab` binary from it and builds everything
else on a digest-pinned `node:26.15.0-trixie-slim` image. `BASE_IMAGE` has no default so no registry path is
baked in. Versioning and tags are covered in
[Releases](../operations/releases.md#component-notes).

OpenCode follows the conversation’s approval settings for connector and tool
calls. Where the backend already asks before a computer action, it remains the
single source of that approval. The local shell restrictions still apply.

## Connecting a runtime to Mexerica

Follow [the runtime guide](../../apps/runtime/README.md#connecting-it-to-mexerica).
Issue a join token with `mexerica-admin join-token` and pass it on standard input
to `mexerica agent --join -`. The computer opens the outbound tunnel. A runtime
shares files and provider sign-in across its workload; use separate environments
where isolation matters.

## Shared with the Desktop local runtime

Most of `image/` is reused by the local runtime Desktop and the CLI run. The
authoritative list is `RUNTIME_SOURCES` in
`apps/desktop/local-runtime/bundle-stamp.mjs`; the Dockerfile, provider
`openab-config.*.toml`, `runtime-start.sh`, `seed-codex-auth.sh`,
`sync-skills.sh`, `hermes-login.mjs` and `tools/` are managed-only. Validate
the Desktop bundle as well when modifying a listed file. See
[Desktop local runtime](../desktop/local-runtime.md).

The ACP shim repeats instructions for an agent without a system prompt slot
on the next prompt after a sharp drop in that session's reported context.
OpenCode can reuse a recognized initialization reply for the same executable
and handshake, then start the session with its own configuration. Unrecognized
metadata and separate provider or Vault settings stay on the normal startup path.

## Tests

`apps/runtime/test/` (about 60 Node test files plus an image smoke script) covers
the start script, defaults, session homes and skills, login wiring per provider,
reply images, release safety and publish gates.
