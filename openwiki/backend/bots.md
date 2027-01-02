---
type: subsystem
title: Bots and channels
description: What a Mexerica Bot is (a persistent agent conversation with a name and face), how Bots are created, onboarded and imported, how their presence is computed, and how group channels wake Bots on posts and mentions.
tags: [backend, bots, channels, mentions, onboarding]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T04:05:49.026Z
sources:
  - id: openwiki-source-7674629c81458ba7539a2046
    resource: repo://apps/backend/src/config/mexerica-owed-wakes.ts
  - id: openwiki-source-46e0bbef85c6bf4a0e7d8548
    resource: repo://apps/backend/src/lib/agent/bot-import/manifest.ts
  - id: openwiki-source-feed55ec6731e5a7c525a2e5
    resource: repo://apps/backend/src/lib/agent/bot-onboarding.ts
  - id: openwiki-source-b1f575079e7af8c07db4bfd1
    resource: repo://apps/backend/src/lib/agent/bot-presence.ts
  - id: openwiki-source-1d8e29d9c92b36eb1e23048a
    resource: repo://apps/backend/src/lib/agent/bots.ts
  - id: openwiki-source-26d239fdd0f7055d7e709710
    resource: repo://apps/backend/src/lib/agent/channel-chat.ts
  - id: openwiki-source-779d95bf27794d7fa3275966
    resource: repo://apps/backend/src/lib/agent/channel-wake.ts
  - id: openwiki-source-311e957350ac3ba0c2bd6d50
    resource: repo://apps/backend/src/lib/agent/entity-link.ts
  - id: openwiki-source-c7d219a7b78f5c232eddbcd7
    resource: repo://apps/backend/src/lib/agent/entity-refs.ts
  - id: openwiki-source-fb958706942973dd95d8671a
    resource: repo://apps/backend/src/lib/agent/mentions.ts
  - id: openwiki-source-b8c20fb2ed6b167cc13ce723
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channel-invites.ts
  - id: openwiki-source-d296e57467c69e4eb24726d0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.ts
  - id: openwiki-source-311f4eee15f663a3a5e3cd7e
    resource: repo://apps/backend/src/mexerica/berga/routing-catalog.ts
  - id: openwiki-source-7a005867fc4f32f073b9a060
    resource: repo://apps/backend/src/mexerica/bot-bridge/channel.ts
  - id: openwiki-source-90e91384d657c65eeabbb29f
    resource: repo://apps/backend/src/mexerica/bot-bridge/visit-guide.ts
  - id: openwiki-source-9b89812c83fc23c567986623
    resource: repo://apps/backend/src/mexerica/bot-from-maker.ts
  - id: openwiki-source-6741a7ecee321c57d5da471f
    resource: repo://apps/backend/src/mexerica/engine/routes.test.ts
  - id: openwiki-source-06cd8fc5d1ebe4a0b0fe30f4
    resource: repo://apps/backend/src/mexerica/follow-up-end.ts
  - id: openwiki-source-71a1793910d6fc8db67e934d
    resource: repo://apps/backend/src/mexerica/home/sections-store.ts
  - id: openwiki-source-97f95205cb47f0e5dd99f3b1
    resource: repo://apps/backend/src/mexerica/loops/policy.ts
  - id: openwiki-source-3a57fa193caa9189efe39fd5
    resource: repo://apps/backend/src/mexerica/owed-wakes/sweep.ts
  - id: openwiki-source-408efa2c75bc9cd7f1415ee2
    resource: repo://apps/desktop/electron/agent/channels.ts
  - id: openwiki-source-0427201c814245a7b97b190c
    resource: repo://apps/desktop/electron/mexerica/bot-faces.ts
  - id: openwiki-source-70d0d92d5c9005b3c8aca5f1
    resource: repo://apps/desktop/src/components/sidebar/SidebarPageList.tsx
  - id: openwiki-source-322cde77cfe40948b6f3abc6
    resource: repo://apps/desktop/src/mexerica/bot-settings/BotSettingsDetail.tsx
  - id: openwiki-source-d16492cd7672df249d26c0bb
    resource: repo://apps/desktop/src/mexerica/BotConnectionPolicies.tsx
  - id: openwiki-source-7823bdf9a19b658ecd583028
    resource: repo://apps/desktop/src/mexerica/home/BotSessionGroups.tsx
  - id: openwiki-source-01086d93e3991de3c04de29f
    resource: repo://apps/desktop/src/mexerica/home/moveToItems.ts
  - id: openwiki-source-5fd30662969ac8e472dea02f
    resource: repo://apps/desktop/src/mexerica/home/sections.ts
  - id: openwiki-source-30235e7950c333bd644a7581
    resource: repo://docs/bot-starters.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Bots and channels

A **Bot** is not a separate kind of agent: it is an ordinary persistent agent
conversation that has a name, an avatar and an owner, and that its owner can
chat with one-on-one. A **channel** is a group conversation where people and
several Bots post. The code is in `apps/backend/src/lib/agent/` (`bots.ts`,
`bot-onboarding.ts`, `bot-presence.ts`, `channel-*.ts`, `mentions.ts`) and the
agent-facing tools in `apps/backend/src/lib/claude-code-preview/preview-tools/`.

## Creating a Bot

`createBot` (`bots.ts`) runs when someone presses "+" on Bots or an agent calls
the `create_bot` tool. It stores the conversation shell before anyone types:

- **Owner and chat**: the creating user owns it, so it is their 1:1 chat.
- **Runtime**: resolved for a new conversation unless one was given, and stored
  before the first turn so every list shows the right agent mark.
- **Credentials**: the selection given when the Bot is made; otherwise the
  owner's default team credential access. A Bot made by an agent starts with
  that agent's own selection, connection choices and project limit
  (`mexerica/bot-from-maker.ts`). A migrated Bot import gets no conversation
  credentials. If the default cannot be computed the Bot is still created with
  none and asks its owner to choose.
- **Avatar**: given, or derived deterministically from the session id.
- **Permission mode**: full access when a person chose it, the calling agent's
  own mode when an agent made it (`initializeSessionBypass`).
- **Starter instructions**: onboarding or the `coordinate` starter store
  standing instructions (`bot-starters.ts`).

On a server that supports Bot roles, an older Desktop can change the tint
without replacing a stored role. Its editor sends a legacy face and tint
together, whether or not the owner meant to pick that face. The server keeps the
role even when the legacy face differs from the default, and rejects the write
if the face changes between its read and write. The old editor cannot replace a
stored role with a legacy face. See the
[self-hosted upgrade and rollback guide](../../docs/releases.md#updating-and-rolling-back-bot-avatars).

### Mascots in New Bot

When the server advertises `visualOnlyAvatar`, Desktop sends that flag when it
creates an onboarding Bot with a catalog avatar. The conversation stores it on
insert. Berga then ignores the avatar when it describes what the Bot does.

### Starters and onboarding

`docs/bot-starters.md` describes the design. Every Bot is an ordinary agent:
there is no primary/"chair" Bot or special coordination permission. The default
starter is discovery (asking about its purpose one question at a time); the
optional coordination starter establishes delegation, follow-up, reporting and
validation as its working style through sub-agent Tasks (`create_thread`,
`list_tasks`, `report_task`). Confirmed responsibilities are saved with the
`update_self` tool.

`startBotOnboarding` (`bot-onboarding.ts`) runs once, when the owner opens the
new Bot's private chat, and never wakes an existing Bot. The server validates
the owner, team and private single-Bot channel, then atomically claims the
pending introduction so concurrent calls do not duplicate it. `greetFromTask`
lets a Bot that a Task created greet its owner in their first private chat.

### Importing Bots

`lib/agent/bot-import/` imports Bots from an uploaded bundle validated against a
manifest schema with hard limits (100 MB upload, 500 MB expanded, 25 MB per
file, 10 000 entries, a maximum compression ratio), with keys, names,
instructions and memories length-bounded. Routes are in
`routes/agent/routes-bot-imports.ts`.

## Bot settings on Desktop

Open **Settings → Bot settings** to see each Bot's icon and assigned computer,
or an indication that no computer is selected. Selecting a Bot opens its details
inside Settings, not a conversation. Use **Bot settings** to return to the list
or **Open chat** when available to start chatting.

### Connection permissions

Under the Bot's settings, **Connection permissions** lists each connection the
person manages, grouped by service. Each row offers the levels the connection
supports: none, read only, custom selected actions or all actions. A connection
that cannot tell its actions apart offers only none or all. Services with more
than 20 connections start closed. Choosing all actions for a whole service asks
for confirmation first.

## Choosing an engine

The Bot editor can bind an eligible Bot to a verified profile on the owner's
computer. A switch requires explicit confirmation, checks the current owner,
device, connection and revision, and refuses work in progress, queued work or
pending approvals. Only that Bot changes. Its transcript stays intact and the
previous connection is retained for an explicit return.

If a profile was removed, recovery requires a live, verified replacement. A
temporarily offline computer alone is not grounds for replacing it. Recovery
does not silently select another provider. See
[embedded engine](../desktop/local-runtime.md#embedded-engine).

## Presence

`botPresence` (`bot-presence.ts`) gives every surface the same answer to "can
this Bot reply now?" without storing anything: `online`, `busy` (a turn is
running) or `offline` with a reason — `owner_removed`, `runtime_deleted`,
`runtime_disabled`, `computer_offline`, `agent_unavailable`, `sign_in_required`
or `usage_limit` (with a reset time when known).

### Connecting an external Grok Bot

The linked Grok Bot keeps its account and tools outside Desktop. It checks for
messages itself with `check_in`, and rooms listed as pending are checked again
by room id. Pausing it in one channel affects only that channel.

## Channels

A channel conversation lists its member agents in `agentSessionIds`. Agents read
and write it with the `channel_read`, `channel_post` and `channel_create` tools
(`preview-tools/channels.ts`).

```mermaid
sequenceDiagram
  participant P as Person
  participant CH as Channel
  participant B1 as Bot A
  participant B2 as Bot B
  P->>CH: post (postChannelMessage)
  CH->>B1: wake notice + unread posts
  CH->>B2: wake notice + unread posts
  B1->>CH: channel_post during its turn
  Note over B1: turn ends (wakeAfterTurn)
  CH->>B2: one wake with everything Bot A said
```

- `postChannelMessage` (`channel-chat.ts`) records a post with its files. A
  **person's** post wakes the channel's agents immediately; an **agent's** post
  waits until its turn ends, so everything it said in that turn wakes the others
  once (`wakeAfterTurn`). A resent id is stored and announced once. While
  `MEXERICA_OWED_WAKES_ENABLED` is on, a person's post is recorded as owed wakes
  before it is delivered, so a server that dies first still wakes the agents
  (`mexerica/owed-wakes/sweep.ts`).
- No count stops agents from waking each other; the channel guidance tells them
  to post only when a message concerns them.
- `wakeChannelAgents` notifies every member agent except the author. A failed
  wake is logged and recorded as a failed reply so it can be retried.
- `channel-wake.ts` delivers the notice: if the Bot's owner is already running a
  turn, the notice **steers** that turn; otherwise it queues and becomes its own
  turn. A queued notice keeps trying to steer for a bounded number of attempts
  (15 × 2 s). `withChannelPosts` embeds the posts the agent has not read into
  the notice. They are marked read only when the turn is handed over, and a
  refused or failed turn gets the same posts again.

Tools can name a Mexerica object in a channel post with a typed `ref` on the
post, or with a `uri` link in its text (`entity-link.ts`, `channels.ts`). Each
viewer's app asks the server what the object is now, and one they may not see
reads the same as a missing one.

## Mentions and invites

`mentions.ts` resolves `@mentions`:

- `resolveMentions` narrows the ids the composer claims to the team's members
  and names them on the server, so stored metadata never carries client-supplied
  names.
- An agent's post has no chips; its `@Name` text is matched against the team.
- `noteMentions` sends each mentioned person a push. People who can reply there
  also get an Inbox entry, kept until they speak there or, in a channel, read
  it.
- `notePost` pushes a channel post to its mentions and, for an agent's post, to
  people watching the channel.
- `inviteToConversation` brings teammates into a shareable conversation on
  someone's behalf, with an entry so their Desktop announces the invite.
- A one-to-one Bot chat stays one-to-one. An agent's channel invite cannot add
  people or Bots there, and group work opens a new chat.

## Sessions and scheduled runs

A Bot can schedule checks on itself through loops, and the interval backs off
between checks.

When a scheduled follow-up reaches its end date, only the worker that disables
the trigger attempts to post a system note in the owner's language. The target
conversation must still exist, be unarchived and belong to the same team. A
failed note does not prevent the trigger from stopping. See
[follow-up notices](../operations/self-hosting-deployment.md#follow-up-notices).

Sessions in the Bots list organize session IDs into named, collapsible groups.
On Desktop, the Bots heading has a **New Session** button, and it shows how many
Sessions there are. Drag a pinned Bot onto a Session or use **Move to**. Both
paths unpin the Bot so it appears in the destination. After **Move to**
succeeds, the screen reader announces the Bot and its destination once. Desktop
sends a revision with layout changes and replays a change once when the server
answers with a conflict.

## Related

- Turn admission and queues:
  [Conversations, messages and turns](conversations-and-turns.md).
- The same Bot in Slack or Discord:
  [Chat platform integrations](chat-platform-integrations.md).
- Bot instructions and memory:
  [Memory, skills and instructions](memory-and-skills.md).
