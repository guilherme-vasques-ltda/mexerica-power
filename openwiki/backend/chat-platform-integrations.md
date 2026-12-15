---
type: integration
title: Slack, Discord, Lark and WhatsApp integrations
description: How Mexerica agents answer in Slack, Discord, Lark/Feishu and WhatsApp — inbound event verification and de-duplication, channel and user mappings, how an agent run's frames are rendered as platform replies, and tool approvals from chat.
tags: [backend, slack, discord, lark, integrations]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-d296e57467c69e4eb24726d0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.ts
  - id: openwiki-source-46d6f914e6ce2c1a197b87b0
    resource: repo://apps/backend/src/lib/discord/gateway.ts
  - id: openwiki-source-f45c6e5f39e98fcbf9eeba49
    resource: repo://apps/backend/src/lib/lark/agent-bot.ts
  - id: openwiki-source-17b3762b947e9e6914e7b36d
    resource: repo://apps/backend/src/lib/lark/stream-sink.ts
  - id: openwiki-source-f4f438b825e8231ae0b56f8a
    resource: repo://apps/backend/src/lib/slack/agent-outbound/read.ts
  - id: openwiki-source-e43c83682b4a52c527990b2c
    resource: repo://apps/backend/src/lib/slack/external-chat-post.test.ts
  - id: openwiki-source-a0056d2319089cbb3b9a07e9
    resource: repo://apps/backend/src/lib/slack/external-chat-post.ts
  - id: openwiki-source-fe47b87b489057697893b668
    resource: repo://apps/backend/src/lib/slack/stream-sink.ts
  - id: openwiki-source-91b0c49f866d81920522046d
    resource: repo://apps/backend/src/mexerica/whatsapp/host-inbox.ts
  - id: openwiki-source-c534deda1bbc56fe9e20d99c
    resource: repo://apps/backend/src/mexerica/whatsapp/turn-runtime.ts
  - id: openwiki-source-58306cfaa1e2964ae55e2d6e
    resource: repo://apps/backend/src/mexerica/whatsapp/wake-worker.ts
  - id: openwiki-source-7814a984b6492c4126fa5a6f
    resource: repo://apps/backend/src/routes/discord/interactions.ts
  - id: openwiki-source-0e658d40a29974de1b52301b
    resource: repo://apps/backend/src/routes/lark.ts
  - id: openwiki-source-db0761832f4afaefbede25e6
    resource: repo://apps/backend/src/routes/slack/events.ts
  - id: openwiki-source-932b947c75ef6bd0ddcf0697
    resource: repo://apps/backend/src/routes/slack/history-files.ts
  - id: openwiki-source-6cce6031d056d7d363d4d424
    resource: repo://apps/backend/src/routes/slack/tool-approval-decide.ts
  - id: openwiki-source-53dca0cbc9ac76fc68b39a12
    resource: repo://apps/desktop/src/mexerica/whatsapp/WhatsappPane.tsx
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Slack, Discord, Lark and WhatsApp integrations

The same agent conversation that runs in the app can be dropped into a chat
platform channel. Each platform has a library under
`apps/backend/src/lib/<platform>/` (API client, OAuth/installation, stores,
reply sink) and HTTP handlers under `apps/backend/src/routes/<platform>/`. The
platform-facing endpoints are mounted at `/slack`, `/discord` and `/lark`;
installation and OAuth callbacks live under `/slack-app` and `/discord-app`.

All three share one idea: **the model never posts to the platform directly.**
Its visible text is the reply. The backend subscribes to the agent run's frames
(the same frames the app streams over SSE, see
[Conversations, messages and turns](conversations-and-turns.md)) and renders them
through a platform-specific _stream sink_.

## Slack

### Inbound events

`POST /slack/events` (`routes/slack/events.ts`):

1. Refuses with `503` unless a Slack signing secret is configured, and verifies
   the `X-Slack-Signature`/timestamp over the raw body (`401` on mismatch).
2. Answers `url_verification` challenges and ignores non-callback envelopes.
3. **De-duplicates** by atomically claiming the `event_id` in Mongo
   (`claimSlackEvent`); a duplicate delivery returns `{duplicate: true}`.
4. Handles the event in the background while refreshing the claim every
   60 seconds, and marks the event `failed` with the error if it throws.

Dispatch by event type: `app_home_opened` renders the Home tab; messages and
mentions in a channel linked as an _external chat_ go there first;
`app_mention` starts or continues a thread conversation; assistant-thread
lifecycle events handle Slack's AI-assistant pane; `message` in a DM
(`channel_type: im`) is an assistant message, otherwise a thread reply.

Slash commands, interactions (buttons) and the channel/user mapping management
routes are registered alongside (`routes/slack.ts`).

### Mappings

Collections exported from `lib/slack/agent-bot.ts` hold the bridge state:
channel mappings (which Bot answers in a Slack channel, per team), user mappings
(which Mexerica user a Slack user is), agent threads, processed events and reply
feedback. Speaking in a thread is joining the session, as in the app; a
participant's turn is theirs while they may use the conversation's computer
(`routes/slack/turn.ts`).

### Replies

`lib/slack/stream-sink.ts` turns frames into plain thread replies paced like a
person: text buffers into the current utterance, and when the agent heads into
a tool call the utterance is posted and a transient status line shows the tool's
label ("Thinking" during reasoning). Nothing is streamed or edited afterwards,
and Slack delivery is best-effort: a failed post is logged and dropped. All
Slack I/O runs on a serial queue. Produced files are attached after the turn.

File entries in Slack history are shown as references by default. When file
content is requested, the Slack integration reads it through the conversation,
without placing private Slack URLs in the returned message history.

A Bot can add `inThread` with a reply to a known message to open a Slack
thread. Without it, a top-level reply stays in the channel; replies already in
threads stay there. Internal chats and Telegram behave as before.

### Approvals from Slack

Tool approvals and permission grants are posted as interactive cards
(`tool-approval-cards.ts`, `permission-cards.ts`). A button press is handled by
`handleToolApprovalInteraction`, which resolves the pending decision wait for
that session and tool call — the same wait the app's approval card resolves
(see [ACP bridge](acp-runtime-bridge.md#permission-requests)).

## Discord

- `POST /discord/interactions` receives slash commands and button interactions.
- When no HTTP Interactions Endpoint is configured, the backend connects to the
  Discord **gateway** itself (`lib/discord/gateway.ts`). Only one backend
  instance holds the gateway at a time, through a Mongo lease
  (`discordGatewayLeases`, 30 s, renewed while connected); others stand by.
- Both transports acknowledge first (a deferred, ephemeral response) and do the
  database and agent work afterwards (`dispatchDiscordInteraction`), then edit
  the response; on failure the user sees a generic retry message.
- Mentions, message admission, attachments, approvals with claim semantics and
  missed-message recovery live in `routes/discord/` (`mention.ts`,
  `message-admission`, `approval-claim.ts`, `message-recovery.ts`).

## Lark / Feishu

- Each team registers its own custom app and sets its Event Request URL to
  `/lark/events/:appId` (`routes/lark.ts`). The app id is in the URL because the
  encrypted body hides it, and the Encrypt Key is stored per app. A payload that
  decrypts with the app's stored key proves the sender knows the shared secret.
  The route verifies and decrypts synchronously, answers challenges, and
  dispatches the work detached.
- Chat mappings distinguish "never linked" (auto-link) from "disabled by an
  admin" (stay quiet). 1:1 DMs carry no chat mapping, so the sender's own user
  mapping anchors the team (`lib/lark/agent-bot.ts`).
- `lib/lark/stream-sink.ts` renders one streamed interactive card: text becomes
  the card body, reasoning a "thinking" step, and each tool call a step that
  flips from in-progress to complete or error. Rendering is throttled and a
  Lark failure can never break the run's frame loop.
- Disconnecting wipes the team's Lark bridge records so a reinstall never reuses
  stale threads or mappings.

## WhatsApp on the Bot’s computer

The Desktop channel pane explains when a Bot needs a computer. The bridge handles
the number and inbound messages. A wake uses the runtime pinned to the Bot's own
conversation and checks that its owner can still use it. If the computer or
sign-in is unavailable, check the number's status and reconnect that computer;
the worker does not silently switch to another user's runtime.

## Related

- Bots and channels inside Mexerica: [Bots and channels](bots.md).
- Connected-account bindings for Slack/Discord installations:
  [Connected accounts, connectors and credentials](integrations-and-credentials.md).
