---
type: subsystem
title: Conversations, messages and turns
description: The Mexerica conversation model (owner, participants, access, archive), how POST /agent/chat admits a message as a running turn or queues it, how runs are streamed and re-attached, how decisions and approvals wait, and how idle conversations are archived.
tags: [backend, conversations, turns, queue, streaming]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-c38df3a6392516d0de5314fd
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/voice/VoiceSettings.kt
  - id: openwiki-source-cd33831be349447f1bc31be1
    resource: repo://apps/backend/src/config/mexerica-voice.ts
  - id: openwiki-source-4beac654c564c92dc7feb2f2
    resource: repo://apps/backend/src/lib/agent/ai-sdk-history-compat.test.ts
  - id: openwiki-source-334a9e1e084819ffeef1a85e
    resource: repo://apps/backend/src/lib/agent/conversation-auto-archive.ts
  - id: openwiki-source-f808c2c534684e4739c1e7e9
    resource: repo://apps/backend/src/lib/agent/db/access.ts
  - id: openwiki-source-1af5a9cac0e31555cace4625
    resource: repo://apps/backend/src/lib/agent/db/shared.ts
  - id: openwiki-source-40b33f339e92df30b430e6e3
    resource: repo://apps/backend/src/lib/agent/deliver-waiting-answers.ts
  - id: openwiki-source-82bc6889088ed27c0c6daf6b
    resource: repo://apps/backend/src/lib/agent/pending-messages.ts
  - id: openwiki-source-ba12308d700629e537f6e474
    resource: repo://apps/backend/src/lib/agent/run-admission.ts
  - id: openwiki-source-fddcc89159d6a49f5b415eb2
    resource: repo://apps/backend/src/lib/agent/task-report-delivery.ts
  - id: openwiki-source-3a9040d001af1c1d4ebdbf79
    resource: repo://apps/backend/src/lib/agent/task-reports.ts
  - id: openwiki-source-fe97bf5bfc000d1a398dc7f0
    resource: repo://apps/backend/src/lib/agent/tools-skilled/decision-secrets.ts
  - id: openwiki-source-38745c2c8cc2527bd565289e
    resource: repo://apps/backend/src/lib/agent/tools-skilled/decision-tools.ts
  - id: openwiki-source-895d607db5af991985890d8e
    resource: repo://apps/backend/src/lib/agent/tools-skilled/local-tools.ts
  - id: openwiki-source-c874c06985c39aa0960e9038
    resource: repo://apps/backend/src/lib/agent/trigger-scheduler.ts
  - id: openwiki-source-6ac1e19355679ed18f350b52
    resource: repo://apps/backend/src/lib/agent/waiting-answers.mongo.test.ts
  - id: openwiki-source-4b1591a11c36afff76a7173c
    resource: repo://apps/backend/src/lib/claude-code-preview/decision-waiter.ts
  - id: openwiki-source-f5d3802b59beff600742c6b2
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-prompt.test.ts
  - id: openwiki-source-4c8b142406b3848733bb3b59
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-prompt.ts
  - id: openwiki-source-99ead5c12a50c1227d2b134b
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.test.ts
  - id: openwiki-source-d296e57467c69e4eb24726d0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.ts
  - id: openwiki-source-186ff8cb3c63510b8c221d7c
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/decision-requests.ts
  - id: openwiki-source-ff86b31b2770eacdbaf36b5f
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/decisions.test.ts
  - id: openwiki-source-ae7832303c0729b15549c1c2
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/local-exec.ts
  - id: openwiki-source-c0acfd7bc4302c11bad5a1a9
    resource: repo://apps/backend/src/lib/diagram-ops.test.ts
  - id: openwiki-source-d42beab3a8cf93ae1c7cef87
    resource: repo://apps/backend/src/mexerica/agent-prompt/engine.test.ts
  - id: openwiki-source-6719860b1600b915f87fb128
    resource: repo://apps/backend/src/mexerica/agent-prompt/index.test.ts
  - id: openwiki-source-96a9a1a7f1a1f864d8afa4d3
    resource: repo://apps/backend/src/mexerica/agent-prompt/index.ts
  - id: openwiki-source-bbbb84f318a9473507902382
    resource: repo://apps/backend/src/mexerica/agent-prompt/roles.test.ts
  - id: openwiki-source-a4b28cbf314b147314f863e4
    resource: repo://apps/backend/src/mexerica/agent-prompt/roles.ts
  - id: openwiki-source-9b13f8ea84dc60bb4571e6a4
    resource: repo://apps/backend/src/mexerica/agent-prompt/unattended-turn.test.ts
  - id: openwiki-source-b0aaa95b79afe1f18d2f2e23
    resource: repo://apps/backend/src/mexerica/agent-prompt/unattended.ts
  - id: openwiki-source-640d464eae5b87a453ab1ff6
    resource: repo://apps/backend/src/mexerica/ai-gateway-routes.mongo.test.ts
  - id: openwiki-source-b3a555d1e473cc8fd4d6771f
    resource: repo://apps/backend/src/mexerica/berga/dispatch.mongo.test.ts
  - id: openwiki-source-ffdb1f729b669df23932e340
    resource: repo://apps/backend/src/mexerica/chat-receipts/acceptance.ts
  - id: openwiki-source-7d4a8f97bcf50db1cbdf5325
    resource: repo://apps/backend/src/mexerica/chat-receipts/chat-gate.ts
  - id: openwiki-source-e13d92f70c05a7e2a88f0535
    resource: repo://apps/backend/src/mexerica/chat-receipts/delivery.ts
  - id: openwiki-source-ec8b1e9dc7e29245ed20bf5e
    resource: repo://apps/backend/src/mexerica/chat-receipts/transcript.ts
  - id: openwiki-source-3f7c0cb32fbb101afbc9e144
    resource: repo://apps/backend/src/mexerica/chat-receipts/upload-lab-store.ts
  - id: openwiki-source-5a5de935eab0514b11efc2fc
    resource: repo://apps/backend/src/mexerica/chat-receipts/upload-lab.ts
  - id: openwiki-source-89a4936dcf0e7150bc358d13
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval-bot-chat.test.ts
  - id: openwiki-source-d2860384f9680e062464ae47
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval.test.ts
  - id: openwiki-source-2eb74e91e36b4702dffa48d5
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval.ts
  - id: openwiki-source-913f6afba69ef7763ba8643f
    resource: repo://apps/backend/src/mexerica/computer-wait/barrier.ts
  - id: openwiki-source-484123e3f5ceb2e904adbcea
    resource: repo://apps/backend/src/mexerica/computer-wait/receipts.ts
  - id: openwiki-source-23c31521c33893a245d161de
    resource: repo://apps/backend/src/mexerica/computer-wait/rules.test.ts
  - id: openwiki-source-db840d7b617c81380413682c
    resource: repo://apps/backend/src/mexerica/computer-wait/store.ts
  - id: openwiki-source-5ebd344764b97d41c11e9565
    resource: repo://apps/backend/src/mexerica/context-budget.test.ts
  - id: openwiki-source-a04cfcc540362afc28d73196
    resource: repo://apps/backend/src/mexerica/context-budget.ts
  - id: openwiki-source-34bc7aca9a0bb1fa5632babc
    resource: repo://apps/backend/src/mexerica/decision-cards/late-answer.ts
  - id: openwiki-source-ef1b443182082f67cedc7b35
    resource: repo://apps/backend/src/mexerica/decision-cards/lifecycle.mongo.test.ts
  - id: openwiki-source-ec8d0a72cb7e6155f16e0a43
    resource: repo://apps/backend/src/mexerica/decision-cards/store.ts
  - id: openwiki-source-5bdc2aa3c8bb4275a4e94245
    resource: repo://apps/backend/src/mexerica/dispatched-tool/call-shape.ts
  - id: openwiki-source-d797bc1ea630694cf7a927ac
    resource: repo://apps/backend/src/mexerica/dispatched-tool/dispatched-tool.test.ts
  - id: openwiki-source-5853d63c9a9631d708d19f88
    resource: repo://apps/backend/src/mexerica/dispatched-tool/permission-name.ts
  - id: openwiki-source-0460a12d6648c9fa6c007c71
    resource: repo://apps/backend/src/mexerica/engine/actions.test.ts
  - id: openwiki-source-b5ae8fc74188165b1f27cbf2
    resource: repo://apps/backend/src/mexerica/engine/chat.test.ts
  - id: openwiki-source-60e8542b23dd8bbc26c0744e
    resource: repo://apps/backend/src/mexerica/engine/instructions.ts
  - id: openwiki-source-ed461e33d0b94c698306362b
    resource: repo://apps/backend/src/mexerica/engine/turn-check.test.ts
  - id: openwiki-source-474db89add113588d9c7d0bc
    resource: repo://apps/backend/src/mexerica/owner-typed.mongo.test.ts
  - id: openwiki-source-0e90cb5755d9ea6a13f9ca6d
    resource: repo://apps/backend/src/mexerica/owner-typed.test.ts
  - id: openwiki-source-946b414b8587974a89a10665
    resource: repo://apps/backend/src/mexerica/owner-typed.ts
  - id: openwiki-source-43cf441ea9f589da72bc88b5
    resource: repo://apps/backend/src/mexerica/visual-work.ts
  - id: openwiki-source-52b1d646b0f1e0f74c41a0db
    resource: repo://apps/backend/src/mexerica/voice/relay/berga-call.mongo.test.ts
  - id: openwiki-source-f258d9b59103ea1f1bc8dba0
    resource: repo://apps/backend/src/mexerica/voice/relay/chat.ts
  - id: openwiki-source-227e5dc63a74148971627593
    resource: repo://apps/backend/src/mexerica/voice/relay/consent.ts
  - id: openwiki-source-a6a25c199813920a993d1233
    resource: repo://apps/backend/src/mexerica/voice/relay/engine-list.ts
  - id: openwiki-source-5e2c37b84991af53cac706eb
    resource: repo://apps/backend/src/mexerica/voice/relay/engines.ts
  - id: openwiki-source-5244a61e60e54b1ff479b6a3
    resource: repo://apps/backend/src/mexerica/voice/relay/gemini-bot.ts
  - id: openwiki-source-ea89fdd3ad264a91b78c63aa
    resource: repo://apps/backend/src/mexerica/voice/relay/held-delivery.ts
  - id: openwiki-source-418af34ec702262504d89057
    resource: repo://apps/backend/src/mexerica/voice/relay/operator.test.ts
  - id: openwiki-source-5630e924b1c8c2bcd654374f
    resource: repo://apps/backend/src/mexerica/voice/relay/operator.ts
  - id: openwiki-source-b977f2e6b2f2d055b039a60f
    resource: repo://apps/backend/src/mexerica/voice/relay/queued-run.mongo.test.ts
  - id: openwiki-source-64c46308764e3e6c2e600cfb
    resource: repo://apps/backend/src/mexerica/voice/relay/queued-run.ts
  - id: openwiki-source-454d274a0cde45ae74200e85
    resource: repo://apps/backend/src/mexerica/voice/relay/requests.ts
  - id: openwiki-source-c08c9e2d460aaa8d74c32b0a
    resource: repo://apps/backend/src/mexerica/voice/relay/router.ts
  - id: openwiki-source-6ff0554fe167d48059379cc3
    resource: repo://apps/backend/src/mexerica/voice/relay/socket.test.ts
  - id: openwiki-source-87666b7d29a6fd909ed26b6d
    resource: repo://apps/backend/src/mexerica/voice/relay/suspension.ts
  - id: openwiki-source-ca1b78911bdae2e6c04aa7bc
    resource: repo://apps/backend/src/mexerica/voice/relay/tool-guard.test.ts
  - id: openwiki-source-5637d777de68084934f6232e
    resource: repo://apps/backend/src/mexerica/voice/relay/tool-guard.ts
  - id: openwiki-source-3611d22886b362c25373c6e0
    resource: repo://apps/backend/src/mexerica/voice/relay/turns.ts
  - id: openwiki-source-b02e261721d64654fb1453c9
    resource: repo://apps/backend/src/mexerica/voice/relay/upstream/gemini-live-messages.ts
  - id: openwiki-source-a0cffdf022801212a14c3c3f
    resource: repo://apps/backend/src/mexerica/voice/relay/voice-mark.ts
  - id: openwiki-source-36a2975e215b916e14ea8361
    resource: repo://apps/backend/src/mexerica/voice/relay/voice-turn.mongo.test.ts
  - id: openwiki-source-a03f5011296e00e09f3609c3
    resource: repo://apps/backend/src/mexerica/voice/relay/voice-turn.ts
  - id: openwiki-source-6029c2798a2e2ad2dbb14f74
    resource: repo://apps/backend/src/routes/agent/chat-post-admission.ts
  - id: openwiki-source-639da5eadccc172dbaf1e7c4
    resource: repo://apps/backend/src/routes/agent/routes-auto-mode.test.ts
  - id: openwiki-source-d10fdd4aaf35cbabf90f65b0
    resource: repo://apps/backend/src/routes/agent/routes-auto-mode.ts
  - id: openwiki-source-c764a6e3d27c4fd0844255c6
    resource: repo://apps/backend/src/routes/agent/routes-chat-post-new-conversation.test.ts
  - id: openwiki-source-1fe322301741ed55626dacc9
    resource: repo://apps/backend/src/routes/agent/routes-chat-post.ts
  - id: openwiki-source-0afb4a13a5b102a92aea9a63
    resource: repo://apps/backend/src/routes/agent/routes-conversation-steer.test.ts
  - id: openwiki-source-5bbab352a7f3a61043742dcb
    resource: repo://apps/backend/src/routes/agent/session-queue-turn.test.ts
  - id: openwiki-source-838650e62104cee8d5d4401d
    resource: repo://apps/backend/src/routes/architecture-diagrams.test.ts
  - id: openwiki-source-baee66008cd0f76c2b37f676
    resource: repo://apps/cli/src/config.rs
  - id: openwiki-source-7101f94bdc3b7d13c85a30bf
    resource: repo://apps/desktop/electron/main/mexerica/engine/chat-turn.test.ts
  - id: openwiki-source-d26b7de94cbdcf2f9a8d3c45
    resource: repo://apps/desktop/src/lib/permissionMode.ts
  - id: openwiki-source-b8a54e626b933fdede103bb7
    resource: repo://apps/desktop/src/mexerica/voice/VoiceSettingsSection.tsx
  - id: openwiki-source-c89c8b6897eda28cca06a756
    resource: repo://apps/desktop/src/mexerica/voice/call-answers-notice.test.ts
  - id: openwiki-source-51c53a78fd11084f9e9532b5
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/VoiceSettingsView.swift
  - id: openwiki-source-c2136518ab15313b5e1a09d6
    resource: repo://apps/ios/nuphos-ios/Services/AgentStore.swift
  - id: openwiki-source-e33bc93bcfb2a169fa7c4a1b
    resource: repo://apps/runtime/openab/crates/openab-gateway/src/adapters/computer_wait.rs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Conversations, messages and turns

A **conversation** (also called a session, or a Task when it is a sub-agent
thread) is the unit people and agents share. Its routes are registered on the
`agent` Hono router in `apps/backend/src/routes/agent/` and its domain logic is
in `apps/backend/src/lib/agent/`. For the end-to-end picture see
[System overview](../architecture/system-overview.md); for what happens on the
runtime side see [ACP bridge](acp-runtime-bridge.md).

## Data model

Three Mongo collections back it (`lib/agent/db/shared.ts`):
`agent_conversations`, `agent_messages` and `agent_events`.

Important fields of `AgentConversation`:

- `sessionId` (client-generated UUID), `userId` (owner), `teamId`, `title`,
  `firstMessage`, `messageCount`, `createdAt`, `lastActiveAt`.
- **Bot fields**: `avatar`, `avatarBackground`, `instructions` (written by the
  Bot through `update_self`), `botTemplate`. A conversation with an `avatar`
  that is not a channel is a Bot (see [Bots and channels](bots.md)).
- **Sharing**: `participantIds` (teammates who spoke or were invited),
  `generalAccess` (`none` | `view`, plus `reply` for channels), `watcherIds`
  (who gets push notifications), `readSeq`/`activitySeq` read markers.
- **History**: `timelineEvents` (joins, leaves, moves), uncapped
  `settingsHistory` (agent, model, effort, fast mode), `settingsRevision`
  guarding concurrent settings writes, compaction summary.
- **Hierarchy**: `parentSessionId` links a Task to the conversation that
  manages it.
- **Archive**: `archivedAt`, per-member `memberArchivedAt`,
  `archiveRestoredAt` and an `archiveLog`.

### Access

`lib/agent/db/access.ts` defines who may do what. The owner always may; the rest
of the team sees a conversation only per its `generalAccess`. **Replying follows
the conversation's computer**: whoever may use the runtime the conversation runs
on may reply, so a stored `reply` on a non-channel conversation reads as `view`.
A channel has no computer, so posting follows its members and it may keep
team-wide `reply`. A Bot is its owner's alone: nobody else is invited to it.

## From message to turn

Message authorship is distinct from a verified owner request. Only the
conversation owner's own typed send from a signed-in app qualifies. A voice,
MCP or CLI message cannot substitute for it. The verified typed request
runs without absorbing waiting messages. They run separately afterward,
once and in queue order, without inheriting the owner's authorization.
A queued message can steer a running turn only with server-side
proof of an authenticated app send. A later standalone typed request can
establish owner intent again.

`POST /agent/chat` (`routes/agent/routes-chat-post.ts`) is the single entry for
clients. In order it:

1. Resolves the verified team and the stored conversation, and initialises the
   permission mode for a new conversation.
2. Accepts the client's message tail (`acceptClientTail`), and resolves any
   credential access the request asks for.
3. **Re-attaches** if an in-memory run already exists for
   `(owner, streamId)`; a `resume` request replays from Redis.
4. **Waits for sign-in or the computer**: if someone was asked to sign the
   agent in, or the conversation's computer is offline, the message is queued
   (`session-queue-sign-in.ts`, `session-queue-offline.ts`) and the client
   receives `{status: "queued"}`.
5. **Admits** the message. A turn needs the per-session claim
   (`claimAgentRunForSession` in `lib/agent/run-admission.ts`). Newer runtimes
   report their own execution state (schema version 2) and own admission; a
   message for a busy session is queued for the live turn.
6. Stores a brand-new conversation _before_ accepting the run, because clients
   treat the run's first frame as proof the chat exists.
7. Creates the run, launches the turn in the background and returns its SSE
   stream.

### Session claim

`claimAgentRunForSession` combines an in-process reservation with a Redis
reservation so two backend replicas never run the same conversation at once.
Runtime operations (moving or deleting an agent) refuse with
`503 runtime_coordination_unavailable` without Redis outside development; the
single-replica dev stack runs without Redis.

### Pending queue

`lib/agent/pending-messages.ts` and `pending-queue.ts` hold messages sent while a
turn runs. The queue lives in Redis (`atlas:agentrun-pending:<user>:<session>`)
so the replica owning the run sees it; a local map serves single-process setups,
and the code never falls back to it on a Redis error because another replica may
own the run. A queue has no size cap and no expiry: an accepted message waits
until it runs or its sender is told why it will not.

`claimAgentRunOrEnqueue` (`routes/agent/claim-or-enqueue.ts`) is the race-safe
helper used by chat bridges: transcript messages never overtake queued ones, and
if the turn ended between a failed claim and the enqueue, it reclaims the
session and carries the queued messages into a new turn.

Eligible app messages may **steer** a running turn where supported.
A waiting voice request stays queued until the typed turn releases.

### Waiting for an offline computer

The queue itself does not expire, but an individual send can have a deadline.
With the sender's consent, the server holds a message for its selected
computer for up to 24 hours. Ordinary sends keep the shorter offline grace
period. Reconnection can wake a held send early; otherwise the server checks
again within a minute or at the deadline, whichever comes first.

The hold keeps its position. Reordering cannot move it or carry another
message past it. If the queue loses the reference, later sends wait while
the server restores it from the [durable record](data-model-and-persistence.md#computer-waits).
After a lost acknowledgement the server checks the runtime receipt. An
uncertain handoff requires manual draft recovery, not a blind resend.
See the [Desktop flow](../desktop/agent-chat-ui.md#waiting-for-a-computer).

### Visual context

The server validates the structured selection and keeps it with the message
through queueing. A suggestion in chat does not create a document or task.
For an explicit request, a specialist can update an authorized team document;
Berga coordinates the handoff. Chat-only engines can suggest a text preview
but cannot promise document edits. Ask before moving private content to a
team document. Map writes require a base revision to protect concurrent edits.
Operations and conditional snapshots compete against the same revision.
An older client can read a map but cannot overwrite it without that revision.
See [Desktop negotiation](../desktop/agent-chat-ui.md#maps-and-screens).

### Unadvertised delivery receipts

A staged, unadvertised receipt path is separate from ordinary chat admission. A durable
receipt binds an authenticated actor and conversation to an immutable intent; repeats
can return that receipt before entering turn or permission logic. The transaction
holds the ordinary message and one pending delivery. A worker may claim the delivery
only once, and uncertainty after a launch attempt does not authorize a second launch.
Old clients keep the existing chat path. This does not expose a new active offline
delivery capability or promise atomicity of work done by external services.
The transfer laboratory is an unmounted route factory that requires a simulated
adapter. It reserves and verifies tickets against the existing group and part
without production registration or a public capability announcement.

### Bot base prompt

The backend selects the localized base prompt before adding the Bot's
identity. By default it uses the Mexerica opening and retains the remaining
applicable sections from the original template. If expected sections are
missing, it falls back to the original template rather than applying a
partial change. See the [server setting](../operations/self-hosting-deployment.md#bot-base-prompt).

With the core enabled, a delegated task gets a task role. Grouping a Bot
under another conversation does not turn it into a task. Berga keeps its
own role. The backend marks a turn as unattended only when every input,
including queued messages, is an automation trigger. A user message in
the same turn prevents that designation.

## Runs and streaming

### Gateway context budget

When [optional context pruning](../operations/self-hosting-deployment.md#feature-settings)
is enabled, the gateway can shorten older tool results in an outbound
request of at least 96 KiB. It preserves user messages, message order,
call identities and the two most recent steps. Only complete batches saving
at least 16 KiB qualify. Hosted requests and ambiguous histories stay
unchanged. The stored transcript is not rewritten or summarized. A request
still over the cap returns 413 before reservation.

The [history compatibility tests](../../apps/backend/src/lib/agent/ai-sdk-history-compat.test.ts)
check that streamed text, tool states and attribution survive persistence.
Reloaded messages must render consistently and let a later turn continue
with prior tool calls in its preamble.

An `AgentRun` (`routes/agent/run-registry.ts`) is an in-memory record keyed by
`(owner, streamId)` holding the ordered frames of one turn, its subscribers and
trace. `streamAgentRunResponse` (`run-stream.ts`) serves it as server-sent
events starting at `resumeFrom`, with heartbeats, so a client that reconnects
resumes where it left off. Other consumers attach as **frame sinks** — the Slack,
Discord and Lark bridges render the same frames (see
[Chat platform integrations](chat-platform-integrations.md)).

Turn phases are appended as frames (`saving-turn`, `connecting-model`,
`thinking`, …) so clients can show progress before the first token.

## Decisions and approvals

An approval given through the dispatcher covers only that call. The card shows
the call that was decided, and tool names are normalized before the approval
is checked, so the same tool cannot escape the check under another name.

The live wait and the persisted approval card have separate lifetimes.
When the wait times out, the action does not run. The card can still take
a late reply for up to seven days. A late click records one intent for
delivery to the conversation; it cannot revive the expired runtime request.
Concurrent clicks do not create duplicate messages. An admitted message
closes eligible questions and only the sender's eligible approvals, not
another person's approvals or protected questions.

A turn can wait for a person: tool permission requests, permission grants,
client-side tools that run in Desktop, and approval cards a Mexerica tool shows
(`PreviewWaitKind` in `lib/claude-code-preview/decision-waiter.ts`). Blocking
requests live in OpenAB; Redis holds only the index that routes a wait to its
runtime, never a pending flag or decision payload. Agents also ask questions with
`request_user_decision`, which registers them in the "Needs your input" inbox;
the answer arrives as a new message. Routes for answering are in
`routes-conversation-decisions.ts`.

A lease or recheck job recovers only a previously claimed answer. If a failed
turn released the claim, its answer waits for a normal delivery trigger.

When decision attachments are enabled, an internal channel post can put its
admitted files on the owner's card. The card checks the owner, team, source
session and finished transfer before showing any file. Expired, delivered or
unavailable files are refused; sharing and downloading still use the existing
access checks.

## Other conversation routes

`routes/agent/routes-conversation*.ts` cover reading the timeline and messages,
participants and invites, watching, moving between runtimes, queue inspection,
the conversation's browser, Slack pickup and archive/restore.

## Auto-archive

`lib/agent/conversation-auto-archive.ts` sweeps hourly and archives conversations
idle longer than `config.agent.autoArchiveIdleDays`, counting from both
`lastActiveAt` and the last manual restore. A Bot never archives itself — unless
nobody ever wrote to it, in which case an empty "New Bot" is filed away like a
Task. Archived conversations stay intact and readable; lists hide them only when
asked.

## Embedded Bot turns

The embedded Engine uses a separate, shorter core for chats, Bots and
delegated tasks. The server places it after the chat marker and before
the conversation's instructions. If the [core switch](../operations/self-hosting-deployment.md#bot-base-prompt)
is off or the template cannot be read, the marker and instructions remain.
Changing only the core does not trigger an instruction update in an open
session.

An existing Bot keeps its [selected engine](bots.md#choosing-an-engine).
The backend checks the live Bot, owner, membership and turn before allowing
an embedded action. Chat actions and managed execution have separate grants;
an ordinary conversation credential is not an engine grant. A restored
session without a current grant receives conversation identifiers only.
Group chats cannot request private decisions, and a preference card does
not apply settings without the person's choice.

## Auto Mode

A command approval card can include a short justification of up to 200
characters. Approval applies to one execution, not to a command prefix.
Repeating a command requires a new answer. Elapsed time is not consent.
For a sign-in or human check, the person completes the step in the service
rather than sending credentials in chat.

New conversations default to Auto Mode when no valid choice is saved. Desktop
remembers the last composer choice. Auto Mode is not Full Access: commands
requiring a decision can still prompt the person, including in a Bot chat.
Check both the client selection and the server's permission path when debugging.

For an unattended turn, the server requires an eligible owner–Bot chat before
asking for command approval. The card shows the schedule name as one plain
line, truncating after 40 characters and falling back to “a schedule” if empty.
An unanswered command does not run: the server remembers that request for
the turn and declines repeated attempts on the same computer while cached.
The process keeps at most 500 requests, evicting the oldest first and dropping
entries older than 30 minutes during lookup.
After the 45-second command wait, use the existing card for a late answer.
The same turn should not ask for the command again.

## Live calls

**Current availability:** the shipped list of eligible engines is empty.
No spoken request starts a Bot turn, regardless of provider, consent or
conversation settings. The caller is asked to type the request in the app.
The check also applies to waiting, resumed and delegated voice work. A
refused input is closed so it cannot join the next typed request.
The interruption code `voice_engine_closed` lets clients localize the
reason; older clients can display the supplied explanation.

### Explaining a suspended switch

When Full Access is saved as on but a voice hold prevents it from applying,
the server can return `suspended` with `by: 'voice'`. This explains the
effective state without changing permissions. `waiting` indicates running
or queued work. Only `resume: 'type'` tells the owner that a new typed
request here can restore the setting once that work clears. Without this
hint, clients must not promise that typing will help: the hold may belong
to a parent conversation or the mode may be unavailable for this Task.

### Behavior with an eligible engine

A live call ("Call the Bot" beside the composer) continues the open conversation
with the same Bot. In a GPT-Live call the voice model is only the Bot's voice: it
holds no chat history and no tool. Whatever the person asks or requests is
delegated to the server, which sends it to the Bot as the person's own chat
message in that conversation (`relay/chat.ts`), through the same turn admission
as any other message. The Bot therefore answers with the conversation, its
memory and tools. The message and answer stay in the chat for the text to go on.

The server marks requests originating in a call. A voice turn does not use
Full Access, even when the conversation has it enabled. Actions requiring
approval still ask in the app. The saved setting is not changed. The rule
follows queued, resumed and delegated work, including Bots and Tasks the
turn opens. Ending the call or receiving a scheduled wake-up does not clear
it. Only a verified typed request from the owner in that conversation can
lift an existing hold; it cannot authorize a pending voice delivery.

While the hold applies, server tools are limited to approved reads and
replies to the owner in the verified one-to-one Bot chat. Group posts,
actions and newly added tools outside the allowlist are refused. If the
conversation or its status cannot be verified, the server still restricts
actions. If it cannot identify the private chat, it does not post a reply.

A card requiring a person's decision offers one approval or refusal, never
a standing approval. **Send now** cannot insert a queued spoken request into
another running turn. A resumed turn checks its last inputs, including
delegated voice work, even if the conversation itself has no current mark.
Typing into a running turn does not release the hold.

A Task report records its voice origin when the report is saved. Delivery
to the parent conversation preserves that restriction even if the owner
typed in the Task or parent before delivery. Reports from ordinary work
do not acquire a voice restriction merely by being delivered.

Berga passes the result of a held step to the next step by reference,
not as an instruction. The coordinator still needs the owner's own request
to act. A reference alone is not authorization.

In a Berga call, the person can ask about team activity, requests and recent
work. Forwarding a request, stopping work or proposing a Bot requires a
verified owner message typed in the app. A previous typed message does not
authorize the next voice turn.

The voice provider receives only what the person said and the Bot's answer to a
message this call sent, found by that run's id and redacted first; the chat
history is never copied to it. Voice settings on Desktop, Android and iOS explain
that spoken answers can themselves quote the conversation, files or tool results
and are sent to the voice provider associated with the person's key.

While the turn runs, a fixed note says the Bot is
still working, and a run that left no text is told as finished. A message taken
while the Bot is busy waits in the conversation's queue: the person is told so,
and the call follows it (`relay/queued-run.ts`) by the message's own id to the
turn that took it. Only a turn that started after the message, for the same
person, and that stored the message before its answer is read, and its answer
is told once even when it took two requests. The turn that was already running
and a teammate's turn are never read: nothing is guessed, and the answer shows
in the chat only.

Approval cards stay with the server (`relay/operator.ts`): only a card whose
tool is known to read, announced in full and answered by the person's own plain
yes or no, may be decided by voice; every other card waits in the app. Words
said over the Bot's voice, cut off, or repeated by the provider never start a
second request.

Reaching the Bot from a Gemini Live call is behind a server switch
(`MEXERICA_VOICE_GEMINI_BOT`, off by default): while it is off the choice below
is neither offered nor taken, and a Gemini call only talks, whatever a person
chose before. With the switch on, a Gemini Live call reaches the Bot only for a person who allowed it
(`relay/gemini-bot.ts`): a choice of its own, with a version, kept per person
on the server and never implied by accepting Google's terms. Until then the
call only talks and nothing of the Bot goes to Google, so an app that predates
the choice sends nothing new. With it, Gemini hands a request over by calling
a function without arguments; the server takes the request from what the
person said, never from what the voice model wrote. Gemini gives no word
times, so no card is read to it or answered by voice, and it cannot end the
call. Taking the choice back ends a call that was using it.

Two more things never become a message of the person, on any provider. Words
without a time that arrive within a short margin after the Bot's voice stopped
are taken as its own voice transcribed late, and the person is asked to say
them again; from the second refusal in a row the voice says to type the
request in the app instead of asking again. A bare yes or no while a card waits is not sent to the Bot: it
answers nothing, and the voice says the card is answered in the app.
