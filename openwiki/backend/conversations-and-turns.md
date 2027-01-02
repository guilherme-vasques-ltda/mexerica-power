---
type: subsystem
title: Conversations, messages and turns
description: The Mexerica conversation model (owner, participants, access, archive), how POST /agent/chat admits a message as a running turn or queues it, how runs are streamed and re-attached, how decisions and approvals wait, and how idle conversations are archived.
tags: [backend, conversations, turns, queue, streaming]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:08:41.733Z
sources:
  - id: openwiki-source-698feb1a8e649286dd95396f
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/mexerica/approvaldefault/ApprovalDefault.kt
  - id: openwiki-source-3e5efed23df7b87a79d0e70e
    resource: repo://apps/backend/src/config/mexerica-crash-recovery.ts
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
  - id: openwiki-source-38745c2c8cc2527bd565289e
    resource: repo://apps/backend/src/lib/agent/tools-skilled/decision-tools.ts
  - id: openwiki-source-c874c06985c39aa0960e9038
    resource: repo://apps/backend/src/lib/agent/trigger-scheduler.ts
  - id: openwiki-source-e9c68a044729d25663625de1
    resource: repo://apps/backend/src/lib/claude-code-preview/decision-routes.ts
  - id: openwiki-source-4b1591a11c36afff76a7173c
    resource: repo://apps/backend/src/lib/claude-code-preview/decision-waiter.ts
  - id: openwiki-source-3162dbde573470f88ac4b489
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-permission-bridge.ts
  - id: openwiki-source-d296e57467c69e4eb24726d0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.ts
  - id: openwiki-source-5028eb3ee518e6919591a644
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/owner-question.ts
  - id: openwiki-source-24197b6e7462f497b06c078e
    resource: repo://apps/backend/src/lib/claude-code-preview/runtime-request-store.ts
  - id: openwiki-source-c0acfd7bc4302c11bad5a1a9
    resource: repo://apps/backend/src/lib/diagram-ops.test.ts
  - id: openwiki-source-d42beab3a8cf93ae1c7cef87
    resource: repo://apps/backend/src/mexerica/agent-prompt/engine.test.ts
  - id: openwiki-source-96a9a1a7f1a1f864d8afa4d3
    resource: repo://apps/backend/src/mexerica/agent-prompt/index.ts
  - id: openwiki-source-a4b28cbf314b147314f863e4
    resource: repo://apps/backend/src/mexerica/agent-prompt/roles.ts
  - id: openwiki-source-b0aaa95b79afe1f18d2f2e23
    resource: repo://apps/backend/src/mexerica/agent-prompt/unattended.ts
  - id: openwiki-source-688bd0769432c93785a5287f
    resource: repo://apps/backend/src/mexerica/chat-receipts/send-once.ts
  - id: openwiki-source-661e118f7f6abf69403eab8c
    resource: repo://apps/backend/src/mexerica/chat-receipts/store.ts
  - id: openwiki-source-312114f990f68acfd6e90c88
    resource: repo://apps/backend/src/mexerica/command-guard/capability.ts
  - id: openwiki-source-e7cd0a861ff986d6f82f812f
    resource: repo://apps/backend/src/mexerica/command-guard/reflection.ts
  - id: openwiki-source-2eb74e91e36b4702dffa48d5
    resource: repo://apps/backend/src/mexerica/computer-access/command-approval.ts
  - id: openwiki-source-4c8e4be0afc6fdd10203e471
    resource: repo://apps/backend/src/mexerica/computer-access/unanswered-commands.ts
  - id: openwiki-source-913f6afba69ef7763ba8643f
    resource: repo://apps/backend/src/mexerica/computer-wait/barrier.ts
  - id: openwiki-source-484123e3f5ceb2e904adbcea
    resource: repo://apps/backend/src/mexerica/computer-wait/receipts.ts
  - id: openwiki-source-6c4c88304a64936e1eab1c3e
    resource: repo://apps/backend/src/mexerica/computer-wait/rules.ts
  - id: openwiki-source-db840d7b617c81380413682c
    resource: repo://apps/backend/src/mexerica/computer-wait/store.ts
  - id: openwiki-source-a04cfcc540362afc28d73196
    resource: repo://apps/backend/src/mexerica/context-budget.ts
  - id: openwiki-source-bf2ee6833d5bcc960cfaec17
    resource: repo://apps/backend/src/mexerica/decision-cards/chat-reply.ts
  - id: openwiki-source-3ab33674147d64406e5c83c3
    resource: repo://apps/backend/src/mexerica/decision-cards/kept-yes.ts
  - id: openwiki-source-34bc7aca9a0bb1fa5632babc
    resource: repo://apps/backend/src/mexerica/decision-cards/late-answer.ts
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
  - id: openwiki-source-79317891dfd94ea05d91e325
    resource: repo://apps/backend/src/mexerica/memory-references.ts
  - id: openwiki-source-946b414b8587974a89a10665
    resource: repo://apps/backend/src/mexerica/owner-typed.ts
  - id: openwiki-source-bc3f52994906adf50fac6d83
    resource: repo://apps/backend/src/mexerica/question-files/own-groups.ts
  - id: openwiki-source-eff0f5dfda20421e6a7218f8
    resource: repo://apps/backend/src/mexerica/skyberga/session-permission.ts
  - id: openwiki-source-43cf441ea9f589da72bc88b5
    resource: repo://apps/backend/src/mexerica/visual-work.ts
  - id: openwiki-source-39298171be7d28fbdcf67be5
    resource: repo://apps/backend/src/mexerica/voice/relay/approval-policy.ts
  - id: openwiki-source-1bf6c85b8183f2fd2b3dd0a6
    resource: repo://apps/backend/src/mexerica/voice/relay/call-requests.ts
  - id: openwiki-source-b6fb2a76f18ef1b1abdf8841
    resource: repo://apps/backend/src/mexerica/voice/relay/call.ts
  - id: openwiki-source-1c703bb98f3ce41075c6f075
    resource: repo://apps/backend/src/mexerica/voice/relay/car.ts
  - id: openwiki-source-f258d9b59103ea1f1bc8dba0
    resource: repo://apps/backend/src/mexerica/voice/relay/chat.ts
  - id: openwiki-source-227e5dc63a74148971627593
    resource: repo://apps/backend/src/mexerica/voice/relay/consent.ts
  - id: openwiki-source-9f3afbbd3b2a7f218b549267
    resource: repo://apps/backend/src/mexerica/voice/relay/followed.ts
  - id: openwiki-source-5244a61e60e54b1ff479b6a3
    resource: repo://apps/backend/src/mexerica/voice/relay/gemini-bot.ts
  - id: openwiki-source-28c19c19531ec3514cb6f06c
    resource: repo://apps/backend/src/mexerica/voice/relay/place-automation.ts
  - id: openwiki-source-c08c9e2d460aaa8d74c32b0a
    resource: repo://apps/backend/src/mexerica/voice/relay/router.ts
  - id: openwiki-source-3611d22886b362c25373c6e0
    resource: repo://apps/backend/src/mexerica/voice/relay/turns.ts
  - id: openwiki-source-b02e261721d64654fb1453c9
    resource: repo://apps/backend/src/mexerica/voice/relay/upstream/gemini-live-messages.ts
  - id: openwiki-source-a0cffdf022801212a14c3c3f
    resource: repo://apps/backend/src/mexerica/voice/relay/voice-mark.ts
  - id: openwiki-source-6029c2798a2e2ad2dbb14f74
    resource: repo://apps/backend/src/routes/agent/chat-post-admission.ts
  - id: openwiki-source-1fe322301741ed55626dacc9
    resource: repo://apps/backend/src/routes/agent/routes-chat-post.ts
  - id: openwiki-source-5bbab352a7f3a61043742dcb
    resource: repo://apps/backend/src/routes/agent/session-queue-turn.test.ts
  - id: openwiki-source-7702715d2365454dfd5a8764
    resource: repo://apps/backend/src/routes/agent/voice-send.ts
  - id: openwiki-source-838650e62104cee8d5d4401d
    resource: repo://apps/backend/src/routes/architecture-diagrams.test.ts
  - id: openwiki-source-a1c79b3168862eb03b01209b
    resource: repo://apps/backend/src/routes/architecture-diagrams.ts
  - id: openwiki-source-00afe48ccd88cb51bca1d57a
    resource: repo://apps/cli/src/mexerica/approval_default.rs
  - id: openwiki-source-4b0c5eba6ba7f7e0eed18a27
    resource: repo://apps/desktop/src/mexerica/approval-default/mode.ts
  - id: openwiki-source-b8a54e626b933fdede103bb7
    resource: repo://apps/desktop/src/mexerica/voice/VoiceSettingsSection.tsx
  - id: openwiki-source-f2c306f3a2798079ee6e6046
    resource: repo://apps/ios/nuphos-ios/Mexerica/ApprovalDefault/ApprovalDefault.swift
  - id: openwiki-source-51c53a78fd11084f9e9532b5
    resource: repo://apps/ios/nuphos-ios/Mexerica/Voice/VoiceSettingsView.swift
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
- **Hierarchy**: `parentSessionId` links a Task to the conversation that manages
  it.
- **Archive**: `archivedAt`, per-member `memberArchivedAt`, `archiveRestoredAt`
  and an `archiveLog`.

### Access

`lib/agent/db/access.ts` defines who may do what. The owner always may; the rest
of the team sees a conversation only per its `generalAccess`. **Replying follows
the conversation's computer**: whoever may use the runtime the conversation runs
on may reply, so a stored `reply` on a non-channel conversation reads as `view`.
A channel has no computer, so posting follows its members and it may keep
team-wide `reply`. A Bot is its owner's alone: nobody else is invited to it.

## From message to turn

Message authorship is distinct from a verified owner request. Only a send from
the conversation owner's signed-in app qualifies, typed or said in a live call,
and alone in its turn. An MCP or CLI message cannot substitute for it. The
verified request runs without absorbing waiting messages. They run separately
afterward, once and in queue order, without inheriting the owner's
authorization. A queued message can steer a running turn only with server-side
proof of an authenticated app send. A later standalone typed request can
establish owner intent again.

`POST /agent/chat` (`routes/agent/routes-chat-post.ts`) is the single entry for
clients. In order it:

1. Resolves the verified team and the stored conversation, and initialises the
   permission mode for a new conversation.
2. Accepts the client's message tail (`acceptClientTail`), and resolves any
   credential access the request asks for.
3. **Re-attaches** if an in-memory run already exists for `(owner, streamId)`; a
   `resume` request replays from Redis.
4. **Waits for sign-in or the computer**: if someone was asked to sign the agent
   in, or the conversation's computer is offline, the message is queued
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

`lib/agent/pending-messages.ts` and `pending-queue.ts` hold messages sent while
a turn runs. The queue lives in Redis
(`atlas:agentrun-pending:<user>:<session>`) so the replica owning the run sees
it; a local map serves single-process setups, and the code never falls back to
it on a Redis error because another replica may own the run. A queue has no size
cap and no expiry: an accepted message waits until it runs or its sender is told
why it will not.

`claimAgentRunOrEnqueue` (`routes/agent/claim-or-enqueue.ts`) is the race-safe
helper used by chat bridges: transcript messages never overtake queued ones, and
if the turn ended between a failed claim and the enqueue, it reclaims the
session and carries the queued messages into a new turn.

Eligible app messages may **steer** a running turn where supported.

### Waiting for an offline computer

The queue itself does not expire, but an individual send can have a deadline.
With the sender's consent, the server holds a message for its selected computer
for up to 24 hours. Ordinary sends keep the shorter offline grace period. The
server checks again within a minute or at the deadline, whichever comes first.

The hold keeps its position. Reordering cannot move it or carry another message
past it. If the queue loses the reference, later sends wait while the server
restores it from the
[durable record](data-model-and-persistence.md#computer-waits). After a lost
acknowledgement the server checks the runtime receipt. An uncertain handoff
requires manual draft recovery, not a blind resend. See the
[Desktop flow](../desktop/agent-chat-ui.md#waiting-for-a-computer).

### Visual context

The server validates the structured selection and keeps it with the message
through queueing. A suggestion in chat does not create a document or task. For
an explicit request, a specialist can update an authorized team document; Berga
coordinates the handoff. Chat-only engines can suggest a text preview but cannot
promise document edits. Ask before moving private content to a team document.
Map writes require a base revision to protect concurrent edits. Operations and
conditional snapshots compete against the same revision. An older client can
read a map but cannot overwrite it without that revision. See
[Desktop negotiation](../desktop/agent-chat-ui.md#maps-and-screens).

### Unadvertised delivery receipts

A send that an app may deliver more than once is handled by `sendOnce` on
`POST /agent/chat` (`mexerica/chat-receipts/send-once.ts`). It runs the message
once however many times it arrives, and answers 202 only when the message is
stored or queued. Each such message id has one receipt
(`chat-receipts/store.ts`) bound to the signed-in actor and the conversation, so
a repeat returns the stored outcome before any turn or permission logic runs.
The same id with different content is refused with `409 message_id_conflict`. A
worker claims the pending delivery once, and the receipt lease lasts two
minutes. Apps learn of this path from the offline-send capability on
`/agent/mexerica-queue/capabilities` and send the field only to servers that
announce it; older clients keep the ordinary chat path.

### Bot base prompt

The backend selects the localized base prompt before adding the Bot's identity.
By default it puts the Mexerica core first, replaces the original's opening,
memory and problem reporting sections, and keeps the remaining applicable
sections. If expected sections are missing, it falls back to the original
template rather than applying a partial change. See the
[server setting](../operations/self-hosting-deployment.md#bot-base-prompt).

With the core enabled, a delegated task gets a task role. Grouping a Bot under
another conversation does not turn it into a task. Berga keeps its own role. The
backend marks a turn as unattended only when every input, including queued
messages, is an automation trigger. A user message in the same turn prevents
that designation.

## Runs and streaming

### Gateway context budget

When
[optional context pruning](../operations/self-hosting-deployment.md#feature-settings)
is enabled, the gateway can shorten older tool results in an outbound request of
at least 96 KiB. It preserves user messages, message order, call identities and
the two most recent steps. Only complete batches saving at least 16 KiB qualify.
Repeated memory reads can become references to the earlier copy below that size
too. Hosted requests and ambiguous histories stay unchanged. The stored
transcript is not rewritten or summarized. A request still over the cap returns
413 before reservation.

The
[history compatibility tests](../../apps/backend/src/lib/agent/ai-sdk-history-compat.test.ts)
check that streamed text, tool states and attribution survive persistence.
Reloaded messages must render consistently and let a later turn continue with
prior tool calls in its preamble.

An `AgentRun` (`routes/agent/run-registry.ts`) is an in-memory record keyed by
`(owner, streamId)` holding the ordered frames of one turn, its subscribers and
trace. `streamAgentRunResponse` (`run-stream.ts`) serves it as server-sent
events starting at `resumeFrom`, with heartbeats, so a client that reconnects
resumes where it left off. Other consumers attach as **frame sinks** — the
Slack, Discord and Lark bridges render the same frames (see
[Chat platform integrations](chat-platform-integrations.md)).

Turn phases are appended as frames (`saving-turn`, `connecting-model`,
`thinking`, …) so clients can show progress before the first token.

## Decisions and approvals

An approval given through the dispatcher covers only that call. The card shows
the call that was decided, and tool names are normalized before the approval is
checked, so the same tool cannot escape the check under another name.

The live wait and the persisted approval card have separate lifetimes. When the
wait times out, the action does not run. The card can still take a late reply
for up to seven days. A late click records one intent for delivery to the
conversation; it cannot revive the expired runtime request. Concurrent clicks do
not create duplicate messages. A yes the server may not have passed on is marked
unconfirmed, so the call does not run on it later. An approval whose computer or
agent went away before anyone answered can still be answered, if its card
recorded the exact call and still shows it; any other closes. That call never
ran, and a yes lets the same call run once when the agent makes it again, unless
the person writes something else first (on by default; `MEXERICA_KEPT_APPROVALS`
turns it off). An admitted message closes eligible questions and only the
sender's eligible approvals, not another person's approvals or protected
questions.

A turn can wait for a person: tool permission requests, permission grants,
client-side tools that run in Desktop, and approval cards a Mexerica tool shows
(`PreviewWaitKind` in `lib/claude-code-preview/decision-waiter.ts`). Blocking
requests live in OpenAB; Redis holds only the index that routes a wait to its
runtime, never a pending flag or decision payload. Agents also ask questions
with `request_user_decision`, which registers them in the "Needs your input"
inbox; the answer arrives as a new message. Routes for answering are in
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

`lib/agent/conversation-auto-archive.ts` sweeps hourly and archives
conversations idle longer than `config.agent.autoArchiveIdleDays`, counting from
both `lastActiveAt` and the last manual restore. A Bot never archives itself —
unless nobody ever wrote to it, in which case an empty "New Bot" is filed away
like a Task. The sweep also leaves out Berga, a project's Bot and a Skyberga
chat. Archived conversations stay intact and readable; lists hide them only when
asked.

## Embedded Bot turns

The embedded Engine uses a separate, shorter core for chats, Bots and delegated
tasks. The server places it after the chat marker and before the conversation's
instructions. If the
[core switch](../operations/self-hosting-deployment.md#bot-base-prompt) is off
or the template cannot be read, the marker and instructions remain. Changing
only the core does not trigger an instruction update in an open session.

An existing Bot keeps its [selected engine](bots.md#choosing-an-engine). The
backend checks the live Bot, owner, membership and turn before allowing an
embedded action. Chat actions and managed execution have separate grants; an
ordinary conversation credential is not an engine grant. A restored session
without a current grant receives conversation identifiers only. Group chats
cannot request private decisions, and a preference card does not apply settings
without the person's choice.

## Auto Mode

A command approval card can include a short justification of up to 200
characters. Approval applies to one execution, not to a command prefix.
Repeating a command requires a new answer. Elapsed time is not consent. For a
sign-in or human check, the person completes the step in the service rather than
sending credentials in chat.

A saved pick of the approval mode always wins for a new conversation. With none,
Desktop, iOS, Android and CLI start it in Full Access only on a server that
announces the destructive command check (`catastropheGuard: 1` on
`/agent/bots/capabilities`) and after the app recorded its one-time notice. In
any other case it starts in Auto Mode. In Auto Mode, commands requiring a
decision prompt the person, including in a Bot chat. Check both the client
selection and the server's permission path when debugging.

### Explaining a suspended switch

A turn that has read a hidden order keeps Full Access suspended until that turn
ends: each action asks the person again. The switch keeps the saved preference
and clients show it, but sends use Auto Mode while the suspension lasts. A
Bot-dispatched session never inherits Full Access.

For an unattended turn, the server requires an eligible owner–Bot chat before
asking for command approval. The card shows the schedule name as one plain line,
truncating after 40 characters and falling back to “a schedule” if empty. An
unanswered command does not run: the server remembers that request for the turn
and declines repeated attempts on the same computer while cached. The process
keeps at most 500 requests, evicting the oldest first and dropping entries older
than 30 minutes during lookup. After the 45-second command wait, use the
existing card for a late answer. The same turn should not ask for the command
again.

In Skyberga's own chat no command card is shown. Outside Full Access, a command
runs only while the session acts, on the person's own message and with no check
holding it. Otherwise the agent is told it did not run.

## Live calls

A live call continues the open conversation with the same Bot. The call runs on
the server (`apps/backend/src/mexerica/voice/relay/`), which holds the provider
key, the call's limits and the link to the conversation.

In a GPT-Live call the voice model speaks and listens. When the person asks for
something, a small text router on the person's own key reads only what the
person said, already redacted, and proposes at most one action
(`relay/router.ts`). The server then sends the request to the Bot as the
person's own chat message in that conversation (`routes/agent/voice-send.ts`).
The message carries a voice mark for the apps and the Bot
(`relay/voice-mark.ts`), and the Bot is told it was said in a live call. The
mark neither grants nor removes permission. The Bot's answer to that message is
read back to the call, redacted first (`relay/chat.ts`). The chat history is
never copied to the voice provider.

Each request handed to the Bot leaves a private receipt with its state and a
short preview (`relay/call-requests.ts`), kept for 30 days and at most 30 per
conversation. Nothing else of the call is recorded there.
`MEXERICA_VOICE_REQUESTS` turns these receipts off.

A person can also ask for an automation by place, where their app takes them
(`relay/place-automation.ts`). The server reads it back and the iPhone creates
it after their yes. The server never learns which places the person keeps.

A message taken while the Bot is busy waits in the conversation's queue, and the
person is told so. The call then follows it (`relay/followed.ts`): it waits
until the message has left the queue and its turn is over, or a later message
was taken, and answers with that message's id. Each request said gets a turn of
its own. If the call ends first, or the message never shows in the conversation,
nothing is guessed.

Approval cards follow the call's kind. In a car call an approval a Bot asks for
is never given by speech: the person taps Approve on the car's screen, under For
you or in the app (`relay/car.ts`). They can refuse aloud, and their spoken yes
does create an automation by place they asked for in that call. Other cards take
the words of a plain yes or no that the server matches against its approval
policy (`relay/approval-policy.json`).

Words that arrive within 2.5 seconds after the Bot's voice stopped may be its
own voice coming back, so they are not sent as a message (`relay/turns.ts`). A
bare yes or no is read as a refusal only when it is not such an echo
(`relay/consent.ts`).

Reaching the Bot from a Gemini Live call is behind the server switch
`MEXERICA_VOICE_GEMINI_BOT`, which is off by default
(`config/mexerica-voice.ts`). While it is off, a Gemini call only talks. With it
on, the Bot is reached only for a person who allowed it through a choice of
their own, stored on the server with a version (`relay/gemini-bot.ts`). That
choice is never implied by accepting Google's terms for a call. Gemini hands a
request over by calling a function without arguments, and the server takes the
request from what the person said, not from what the voice model wrote. Only an
automation by place takes arguments, which count while made of the person's own
words.

Berga calls are closed when `MEXERICA_VOICE_BERGA` is off
(`routes/agent/voice-send.ts`). Voice settings on Desktop and iOS say that the
Bot's spoken answers go to the voice provider of the person's key and may quote
the conversation, files and tool results.
