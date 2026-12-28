---
type: subsystem
title: ACP bridge to agent runtimes
description: How the Mexerica backend connects to OpenAB runtimes over the Agent Client Protocol, creates and resumes sessions, streams updates, answers permission requests, exposes its own tools, and moves conversations between runtimes.
tags: [backend, acp, openab, runtime, permissions]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-17T19:13:07.210Z
sources:
  - id: openwiki-source-ab1dc665c2f20402528853b8
    resource: repo://apps/backend/src/lib/claude-code-preview/acp-refusal-notice.ts
  - id: openwiki-source-b834431503595edd8e94dcba
    resource: repo://apps/backend/src/lib/claude-code-preview/conversation-runtime-move.ts
  - id: openwiki-source-f7feb925d0b1730ce7f4520f
    resource: repo://apps/backend/src/lib/claude-code-preview/local-runtime-catalog.test.ts
  - id: openwiki-source-2e44992d495c2fdcd10c4ab0
    resource: repo://apps/backend/src/lib/claude-code-preview/local-runtime-catalog.ts
  - id: openwiki-source-330621ff5e16cf0a1f076297
    resource: repo://apps/backend/src/lib/claude-code-preview/nuphos-tools-mcp.ts
  - id: openwiki-source-df72dd2fbb6a043bc64bd1ff
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-acp-client.ts
  - id: openwiki-source-3f6f465028a62e71ad6ac61b
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-acp-errors.test.ts
  - id: openwiki-source-e30d1356c65fd22bd34092ab
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-acp-timers.ts
  - id: openwiki-source-6bb1d0392fb1208e27db26a2
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-permission-bridge.test.ts
  - id: openwiki-source-3162dbde573470f88ac4b489
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-permission-bridge.ts
  - id: openwiki-source-a42479162e4d737adea1dbcc
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-browser.ts
  - id: openwiki-source-38fc81c83546f1bb9879183e
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-cua-approval.test.ts
  - id: openwiki-source-e5369ad460c69ff24412dd72
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-cua-approval.ts
  - id: openwiki-source-e824a34d7041338b89c22485
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-cua.ts
  - id: openwiki-source-a007dfdd80a244e074ca8af6
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/meeting-transcript-read.test.ts
  - id: openwiki-source-fd1d93a0ca90140f1b91efd1
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/meetings.test.ts
  - id: openwiki-source-c5b8396f84cef8ff839d2ad0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/meetings.ts
  - id: openwiki-source-d377c76cdf0361df7b6e3dcf
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-catalog.ts
  - id: openwiki-source-a8e45670913cbdbfd8b232bb
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-provider.ts
  - id: openwiki-source-3a3b0691cab6d4c386dbfc63
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-refusal.ts
  - id: openwiki-source-ddcc452f58ca32e914c00ec0
    resource: repo://apps/backend/src/lib/meetings/byok-recall.test.ts
  - id: openwiki-source-c3df7a11f4c330313568b718
    resource: repo://apps/backend/src/lib/meetings/credits.test.ts
  - id: openwiki-source-d2bd21ff519acfbee0c5ecfb
    resource: repo://apps/backend/src/lib/meetings/credits.ts
  - id: openwiki-source-baeb360b05a209a658cab18a
    resource: repo://apps/backend/src/lib/meetings/join-availability.test.ts
  - id: openwiki-source-ea9619480beb25a987c368b7
    resource: repo://apps/backend/src/lib/meetings/join-availability.ts
  - id: openwiki-source-7911ebeef16e0bddc6aced60
    resource: repo://apps/backend/src/lib/meetings/meetings.ts
  - id: openwiki-source-fe3d32dc3ad178dd4f1989bd
    resource: repo://apps/backend/src/lib/meetings/passive-and-drive.test.ts
  - id: openwiki-source-5cc06334eb06d1f46550a80b
    resource: repo://apps/backend/src/lib/meetings/recall.test.ts
  - id: openwiki-source-4d18de164fdff57d04a20b60
    resource: repo://apps/backend/src/lib/meetings/reconciler.test.ts
  - id: openwiki-source-67b245f69d148d7d8fffa498
    resource: repo://apps/backend/src/lib/meetings/reconciler.ts
  - id: openwiki-source-fce5bf5280784d289b68a3b3
    resource: repo://apps/backend/src/lib/meetings/restricted-profile.ts
  - id: openwiki-source-ba75cd839b15343ba78b2266
    resource: repo://apps/backend/src/lib/meetings/voice-output.test.ts
  - id: openwiki-source-79ee89c23abda7fffbbdd004
    resource: repo://apps/backend/src/lib/meetings/voice-output.ts
  - id: openwiki-source-9a190b37a59f32e6f0e656f3
    resource: repo://apps/backend/src/lib/meetings/wake-detector.test.ts
  - id: openwiki-source-1096f50f6334c3a3d0eef2be
    resource: repo://apps/backend/src/lib/meetings/wake-detector.ts
  - id: openwiki-source-9ba002f63b2d9b9fedc07cd1
    resource: repo://apps/backend/src/lib/meetings/wake-phrases.ts
  - id: openwiki-source-ccd06a76d2e8e1d482f4cd45
    resource: repo://apps/backend/src/lib/meetings/webhook-auth.ts
  - id: openwiki-source-d2860384f9680e062464ae47
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval.test.ts
  - id: openwiki-source-2eb74e91e36b4702dffa48d5
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval.ts
  - id: openwiki-source-6741a7ecee321c57d5da471f
    resource: repo://apps/backend/src/mexerica/engine/routes.test.ts
  - id: openwiki-source-9560934e49799fecf12f7f1a
    resource: repo://apps/backend/src/mexerica/machine-memory/admission.ts
  - id: openwiki-source-37e997c61eef7379dc910960
    resource: repo://apps/backend/src/mexerica/meeting-maintenance.ts
  - id: openwiki-source-1aad64df82dcf973f5497529
    resource: repo://apps/backend/src/mexerica/plugins/turn-guard.ts
  - id: openwiki-source-0d4bd593ed2d862eb4b5e686
    resource: repo://apps/backend/src/mexerica/plugins/turn-permission.test.ts
  - id: openwiki-source-fcdd29398e3379c7207ad23c
    resource: repo://apps/backend/src/mexerica/plugins/turn-session.mongo.test.ts
  - id: openwiki-source-5185149be998070a26545712
    resource: repo://apps/backend/src/mexerica/turn-guards/acp-watchdog.clock.test.ts
  - id: openwiki-source-b610e04bd84a24b32d08d0bf
    resource: repo://apps/backend/src/mexerica/turn-guards/once-only.ts
  - id: openwiki-source-03a50c21d94f339ace4b31ed
    resource: repo://apps/backend/src/mexerica/turn-guards/turn-watchdog.test.ts
  - id: openwiki-source-41f4ffbaf2619c87ef238125
    resource: repo://apps/backend/src/mexerica/turn-guards/turn-watchdog.ts
  - id: openwiki-source-30565ae0a2a5b08c8f9ed890
    resource: repo://apps/backend/src/routes/agent/chat-preview-autonomous.ts
  - id: openwiki-source-84516e859349142c7f3a6bad
    resource: repo://apps/runtime/README.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# ACP bridge to agent runtimes

The backend never runs a coding agent itself. For each conversation it opens a
session on an **OpenAB** runtime (see [OpenAB gateway](../runtime/openab-gateway.md))
and speaks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP,
JSON-RPC 2.0) over a WebSocket. The code lives in
`apps/backend/src/lib/claude-code-preview/` (the directory name predates support
for agents other than Claude Code). It is driven per turn by
`runClaudeCodePreviewChatTurn` in `apps/backend/src/routes/agent/chat-preview-turn.ts`;
see [Conversations, messages and turns](conversations-and-turns.md) for how a
turn is admitted.

## Supported providers

`mexerica-engine` is a separate local provider, not a runtime image or
team default. Only a matching owner device and reported installation can
offer it. The generic runtime move is not a substitute for the
[Bot editor's switch and recovery flow](bots.md#choosing-an-engine).

`runtime-provider.ts` lists the agent kinds a runtime can host
(`OPENAB_PROVIDERS`): `claude-code`, `codex`, `grok`, `antigravity`, `opencode`,
`hermes`, `dsh`, `pi`, `cursor` and `codebuddy`. The image side of each is
described in [Runtime image](../runtime/runtime-image.md).

## Connecting

`connectOpenAbAcpSocket` (`openab-acp-connect.ts`) opens the WebSocket with two
subprotocols: `openab.bearer.<authKey>` (the runtime's transport key) and
`acp.v1`. URLs that name a local device are opened through the device tunnel
(`openLocalRuntimeSocket`) instead of a direct socket; a tunnel close with code
1006 becomes a `runtime_offline` error telling the person to open Mexerica on that
computer.

Default time limits:

| Window          | Default | Purpose                                                                                                                |
| --------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| connect         | 15 s    | runtime did not accept the socket                                                                                      |
| call            | 30 s    | any non-prompt JSON-RPC call                                                                                           |
| prompt idle     | 180 s   | re-armed by every `session/update`, heartbeats included                                                                |
| prompt progress | 32 min  | re-armed only by real progress; sits just above OpenAB's own 30-minute hard timeout plus grace so OpenAB cancels first |
| first output    | 15 min  | no text, reasoning or tool call yet                                                                                    |
| retire grace    | 30 s    | before a suspect shared socket is closed                                                                               |

The prompt watchdog distinguishes silence from a disconnected runtime.
It keeps a turn alive while a person decides or a tool is still running.
A long silent tool can be marked quiet without being cancelled. A cancellation,
stop or terminal exit reported by the adapter removes that tool from the
running count. Once no tool or human decision remains, the ordinary stall
deadlines apply again. Stop, a real disconnect or
an agent error still ends the turn and clears the watchdog.

## The client

`OpenAbAcpClient` (`openab-acp-client.ts`) wraps one socket:

- `initialize()` performs the ACP handshake.
- `createSession(cwd, mcpServers, systemPrompt, runtime)` sends `session/new`;
  the agent's settings arrive afterwards as a `config_option_update`.
- `loadSession(...)` sends `session/resume` to reattach an existing agent session
  (for example after a transport loss) and reports whether it is still alive.
- `prompt(...)` sends `session/prompt` with text, attachments and metadata, and
  routes streamed text deltas, agent updates (tools, plans, state) and
  permission requests to callbacks.
- `cancel(sessionId)` asks the runtime to stop the turn.

Incoming frames are parsed after `redactSignedTokens`, so backend-signed tokens
that an agent or terminal echoes never reach logs or clients. Dispatch:

- `_openab/session/prompt_accepted` marks a prompt as received by the runtime.
- `session/update` refreshes the timers of matching calls and is routed to the
  session's handlers.
- `session/request_permission` is answered through the permission bridge below.
- other replies settle the pending JSON-RPC call by id.

When a call times out, the client cancels that session; if the socket was also
silent it _retires_ the transport (no new work, closed after the grace period)
rather than killing other conversations sharing it. `runClaudeCodePreviewPrompt`
(`agent-chat-runtime.ts`) reuses a shared team connection, reattaches with
`session/load` after a transport loss and keeps one active turn per conversation.

## Permission requests

For Codex, the server checks the approval itself before the runtime runs the
action.

Native computer-control requests keep the action summary with the pending
decision rather than publishing raw input in the transcript. The approval
belongs to the conversation. See [Desktop controls](../desktop/local-runtime.md#computer-use-permissions).

After a [plugin read](integrations-and-credentials.md#project-progress-in-capy),
`permissionAfterPluginRead` requires a human decision for native and MCP
calls even under Full Access. This also applies to scheduled wake-ups and
resumed background tasks while a read marker is active and the owner has
not sent a [standalone typed request](conversations-and-turns.md#from-message-to-turn)
from a signed-in app. Mexerica tools use their own allowlist.

For a voice-held conversation, a decision is required even for Mexerica
tools. A card presented to the person after an external read or voice hold
cannot grant standing permission. If a runtime offers only a permanent
approval, the request is refused.

`handleOpenAbPermissionRequest` (`openab-permission-bridge.ts`) decides how an
agent's ordinary tool-permission request is answered outside that exception:

1. If **Full Access** applies and the action does not require an explicit
   decision, the bridge selects the
   agent's `allow_once` option and emits an `authorization-decision` frame.
2. A **headless** turn (trigger, wake-up) may auto-allow read-only and
   reply-where-called tools (`unattended-permission.ts`).
3. A fail-fast unattended turn with nobody to ask is rejected (so the agent can
   reply with the refusal) unless it runs in its owner's own Bot chat.
4. Otherwise a wait of kind `agent-permission` is registered and the tool card
   is revealed for the authorized person to answer. The live wait lasts at most
   two minutes (`OPENAB_PERMISSION_DECISION_TIMEOUT_MS`), inside OpenAB's prompt
   window, so a missed approval fails closed.
5. A new admitted message can supersede eligible approvals for its sender.
   A [late card answer](conversations-and-turns.md#decisions-and-approvals)
   is delivered separately and cannot run the expired call.

A _reject_ answer lets the turn continue with the refusal; a _cancel_ ends it.

### Meeting participation

The availability check considers the maintenance pause first, then the
team's meeting account. A rejected team account does not fall back to the
managed account. Without a team account, the managed service must allow
the team. A failed lookup reports unknown availability.

Successful transcript reads include a [data notice](../operations/self-hosting-deployment.md#outside-content-notes)
by default. It applies to the whole result without rewriting individual
segments. Refused reads still return an error without the notice.

The [maintenance pause](../operations/self-hosting-deployment.md#meeting-settings)
applies to both managed and team-owned accounts. It hides `meeting_join`
and rejects new join requests with HTTP 503. Existing calls can still be
reconciled and the leave tool remains available.

When [workspace tool credits](../operations/self-hosting-deployment.md#meeting-settings)
are configured, a managed meeting Bot checks the available balance before
joining. Insufficient credit prevents the join. The balance can shorten the
call limit, and the reconciler makes the Bot leave if credits run out.
Waiting-room time counts toward usage. Retrying a pending settlement does
not count the same call twice. Team-owned meeting accounts are separate.

A [team-owned meeting account](../operations/self-hosting-deployment.md#meeting-settings)
can enable meeting tools independently of the shared account's team list.
Callbacks must match the account used to create the Bot. A connection
change does not transfer existing Bots to another account.

Ordinary speech and chat are buffered in order without starting an agent
turn. A direct chat mention or explicitly calling the Bot by name can wake
the Task with recent context. Spoken calls are recognized across all ten
app languages. Only one spoken request runs at a time, with a default
15-second cooldown. Playback echoes do not trigger another response.

With `voiceMode` enabled, the Bot stays silent until addressed. The
`meeting_speak` tool delivers a concise spoken reply, limited to 350
characters (roughly 20 seconds). Text is shortened at a sentence or word
boundary where possible. If synthesis or audio delivery fails, the reply
goes to meeting chat without ending the call. Voice output does not expand
access to private tools.
The end-of-call event wakes the Task once with a notice that the call has
ended. The [transcript](data-model-and-persistence.md#meeting-bot-records)
stays readable after the call.
The restricted meeting profile requires owner approval for private email,
Drive and CRM operations even when Full Access is selected.

The server records a pending meeting Bot before requesting a join. A
rejection marks it failed. If chat creation and departure both fail,
the active record remains available for reconciliation. A lost end event
can be recovered from the provider. Duration runs from joining, including
the waiting room, through the end of the call. Usage is recorded once per
Bot; retrying an unsettled record does not duplicate it.

`meeting_join` always requires a person's approval for that call, even
with Full Access. There is no standing approval. Unattended turns without
an eligible owner chat cannot join. The meeting Bot posts a pinned notice
in the caller's language identifying itself and explaining where transcripts
go. See [meeting settings](../operations/self-hosting-deployment.md#meeting-settings).

## Mexerica tools exposed to the agent

Besides the team's MCP servers, every session receives the `nuphos-tools` MCP
surface (`nuphos-tools-mcp.ts`): host-control tools that are not plain REST
resources — memory (`save_memory`, `memory_get`), decisions
(`request_user_decision`), artifacts, sub-agent threads (`create_thread`, …),
channels, Boxes, connector setup, local Desktop actions (`local_exec`,
`local_browser`, `local_cua`) and meetings. Tool implementations live in
`preview-tools/`. Antigravity sees a single dispatcher tool instead and is told
how to reach the rest. The MCP transport itself is described in
[Backend MCP endpoints](mcp-server.md).

For runtimes that do not prompt for permission themselves, browser and screen
control use the conversation’s approval settings before running.

## Runtime catalog

`runtime-catalog.ts` combines development endpoints with the computers available
to the caller through `local-runtime-catalog.ts`. A server joins as a computer;
there is no separate team registry of remote URLs and keys. See
[Devices and Boxes](devices-and-runtimes.md).

A missing or no-longer-authorized runtime still returns the same not-found
response. The backend records the refusal category and runtime kind without
including the team or runtime ID in that diagnostic.

An explicit insufficient-balance refusal calls for replenishing the
provider account rather than waiting for a temporary limit to reset.
The normalized notice omits the provider's request ID.

## Moving a conversation to another runtime

Before a move starts, the target computer's memory limit is checked; a target
above its limit refuses the move.

`moveConversationRuntime` (`conversation-runtime-move.ts`) lets only the
conversation owner switch it to another active runtime. Only the history moves:
the next turn opens a fresh agent session whose prompt starts with a plain-text
preamble built from the stored transcript, so Claude Code ↔ Codex is just
another move. Files stay behind on the source runtime's shared `/workspace`.
Automatic fallbacks use the same function and record their reason.
