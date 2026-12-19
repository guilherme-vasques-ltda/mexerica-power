---
type: subsystem
title: Bots and channels
description: What a Mexerica Bot is (a persistent agent conversation with a name and face), how Bots are created, onboarded and imported, how their presence is computed, and how group channels wake Bots on posts and mentions.
tags: [backend, bots, channels, mentions, onboarding]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-df92602e8add99696b771cc3
    resource: repo://apps/backend/src/config/mexerica-loops.ts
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
  - id: openwiki-source-2cc180a3af469fef04a4b32a
    resource: repo://apps/backend/src/lib/agent/db/conversations.ts
  - id: openwiki-source-311e957350ac3ba0c2bd6d50
    resource: repo://apps/backend/src/lib/agent/entity-link.ts
  - id: openwiki-source-c7d219a7b78f5c232eddbcd7
    resource: repo://apps/backend/src/lib/agent/entity-refs.ts
  - id: openwiki-source-fb958706942973dd95d8671a
    resource: repo://apps/backend/src/lib/agent/mentions.ts
  - id: openwiki-source-9c155e54bedd07e1c54a39f7
    resource: repo://apps/backend/src/lib/agent/mexeriquinhas.ts
  - id: openwiki-source-b8c20fb2ed6b167cc13ce723
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channel-invites.ts
  - id: openwiki-source-d296e57467c69e4eb24726d0
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-tools/channels.ts
  - id: openwiki-source-4071569e1bc1b8fabc8b2c1e
    resource: repo://apps/backend/src/mexerica/berga/routing-catalog.mongo.test.ts
  - id: openwiki-source-311f4eee15f663a3a5e3cd7e
    resource: repo://apps/backend/src/mexerica/berga/routing-catalog.ts
  - id: openwiki-source-b710d6ef95089a941ba5d66d
    resource: repo://apps/backend/src/mexerica/bot-bridge/channel.mongo.test.ts
  - id: openwiki-source-c17568425f77cb1ecee29ff2
    resource: repo://apps/backend/src/mexerica/engine/recovery.test.ts
  - id: openwiki-source-6741a7ecee321c57d5da471f
    resource: repo://apps/backend/src/mexerica/engine/routes.test.ts
  - id: openwiki-source-b215886f407eca9a35f4591a
    resource: repo://apps/backend/src/mexerica/engine/switch.test.ts
  - id: openwiki-source-e2a8d529e61967f17ac4037d
    resource: repo://apps/backend/src/mexerica/follow-up-end-sweep.test.ts
  - id: openwiki-source-8fc2cd31872928f067643534
    resource: repo://apps/backend/src/mexerica/follow-up-end.test.ts
  - id: openwiki-source-06cd8fc5d1ebe4a0b0fe30f4
    resource: repo://apps/backend/src/mexerica/follow-up-end.ts
  - id: openwiki-source-928dfae6aa05d9bd25cdc117
    resource: repo://apps/backend/src/mexerica/home/automation-runs.ts
  - id: openwiki-source-71a1793910d6fc8db67e934d
    resource: repo://apps/backend/src/mexerica/home/sections-store.ts
  - id: openwiki-source-1248c1df8c151cb4771d2ce2
    resource: repo://apps/backend/src/mexerica/home/sections.ts
  - id: openwiki-source-9fdaae7013c3baacf8a3d5d9
    resource: repo://apps/backend/src/mexerica/loops/policy.test.ts
  - id: openwiki-source-97f95205cb47f0e5dd99f3b1
    resource: repo://apps/backend/src/mexerica/loops/policy.ts
  - id: openwiki-source-7859c0e4c24f1b1ca543aedf
    resource: repo://apps/backend/src/routes/agent/routes-channels.test.ts
  - id: openwiki-source-fdde486056ddce8635cc6a5e
    resource: repo://apps/backend/src/routes/agent/routes-conversations-avatar.ts
  - id: openwiki-source-408efa2c75bc9cd7f1415ee2
    resource: repo://apps/desktop/electron/agent/channels.ts
  - id: openwiki-source-f75c1589b3a6789d8d82f91c
    resource: repo://apps/desktop/src/components/agent/panel/ModelSelector.tsx
  - id: openwiki-source-f11025ccfdf1fd50372f8023
    resource: repo://apps/desktop/src/components/channels/BotRuntimeSection.tsx
  - id: openwiki-source-37e8e78ceda4765e41f343ab
    resource: repo://apps/desktop/src/components/sidebar/NewChatButton.test.tsx
  - id: openwiki-source-ad67b02301aa719d3f4df798
    resource: repo://apps/desktop/src/components/sidebar/NewChatButton.tsx
  - id: openwiki-source-70d0d92d5c9005b3c8aca5f1
    resource: repo://apps/desktop/src/components/sidebar/SidebarPageList.tsx
  - id: openwiki-source-37f00a6007c5953a79399e47
    resource: repo://apps/desktop/src/components/sidebar/item-context-menu.test.tsx
  - id: openwiki-source-b7264d1be0efe5fc16411e1c
    resource: repo://apps/desktop/src/components/sidebar/useBotPinDrag.session.test.ts
  - id: openwiki-source-0d6b34dbae8b03562813a4d6
    resource: repo://apps/desktop/src/components/sidebar/useBotPinDrag.ts
  - id: openwiki-source-42703c7a91fd15e7bd43e019
    resource: repo://apps/desktop/src/mexerica/BotConnectionPolicies.test.tsx
  - id: openwiki-source-d16492cd7672df249d26c0bb
    resource: repo://apps/desktop/src/mexerica/BotConnectionPolicies.tsx
  - id: openwiki-source-4df3b0f95b65855a9fbcc91b
    resource: repo://apps/desktop/src/mexerica/bot-bridge/ExternalBotContext.tsx
  - id: openwiki-source-ea2b851723f6451259195383
    resource: repo://apps/desktop/src/mexerica/bot-bridge/ExternalBotDialog.tsx
  - id: openwiki-source-7ab2643c2ae7a15d1d3bdcaf
    resource: repo://apps/desktop/src/mexerica/bot-bridge/useExternalBots.test.ts
  - id: openwiki-source-322cde77cfe40948b6f3abc6
    resource: repo://apps/desktop/src/mexerica/bot-settings/BotSettingsDetail.tsx
  - id: openwiki-source-d014175afba8e646d7b1f903
    resource: repo://apps/desktop/src/mexerica/bot-settings/BotsSettings.test.tsx
  - id: openwiki-source-63cbc8c49410269146436c0e
    resource: repo://apps/desktop/src/mexerica/connection-policy-view.test.ts
  - id: openwiki-source-28f461bbe011450ea021e9fd
    resource: repo://apps/desktop/src/mexerica/connection-policy-view.ts
  - id: openwiki-source-a619b69877389858cc5e42ca
    resource: repo://apps/desktop/src/mexerica/home/BotSessionGroups.test.tsx
  - id: openwiki-source-7823bdf9a19b658ecd583028
    resource: repo://apps/desktop/src/mexerica/home/BotSessionGroups.tsx
  - id: openwiki-source-a5d824f4c17a2fae7cdda9ec
    resource: repo://apps/desktop/src/mexerica/home/SessionDropTarget.tsx
  - id: openwiki-source-4de85e20d47b4d20d51dea43
    resource: repo://apps/desktop/src/mexerica/home/moveToItems.test.tsx
  - id: openwiki-source-01086d93e3991de3c04de29f
    resource: repo://apps/desktop/src/mexerica/home/moveToItems.ts
  - id: openwiki-source-30235e7950c333bd644a7581
    resource: repo://docs/bot-starters.md
  - id: openwiki-source-704b8cd6dd156984eeec0e6a
    resource: repo://scripts/e2e/channel/dm-invite-refused.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Bots and channels

A **Bot** is not a separate kind of agent: it is an ordinary persistent agent
conversation that has a name, an avatar and an owner, and that its owner can chat
with one-on-one. A **channel** is a group conversation where people and several
Bots post. The code is in `apps/backend/src/lib/agent/` (`bots.ts`,
`bot-onboarding.ts`, `bot-presence.ts`, `channel-*.ts`, `mentions.ts`) and the
agent-facing tools in `apps/backend/src/lib/claude-code-preview/preview-tools/`.

## Creating a Bot

`createBot` (`bots.ts`) runs when someone presses "+" on Bots or an agent calls
the `create_bot` tool. It stores the conversation shell before anyone types:

- **Owner and chat**: the creating user owns it, so it is their 1:1 chat.
- **Runtime**: resolved for a new conversation unless one was given, and stored
  before the first turn so every list shows the right agent mark.
- **Credentials**: a person's Bot may use everything its owner may use (the
  team's default credential access); a Bot made by an agent gets that agent's
  own selection, so it never has more than its maker. If the default cannot be
  computed the Bot is still created and asks its owner to choose.
- **Avatar**: given, or derived deterministically from the session id.
- **Permission mode**: full access when a person chose it, the calling agent's
  own mode when an agent made it (`initializeSessionBypass`).
- **Starter instructions**: onboarding or the `coordinate` starter store
  standing instructions (`bot-starters.ts`).

On a server that supports Bot roles, an older Desktop can change the tint
without replacing a stored role. Its editor sends a legacy face and tint
together, whether or not the owner meant to pick that face. The server keeps
the role even when the legacy face differs from the default, and rejects the
write if the face changes between its read and write. The old editor cannot
replace a stored role with a legacy face. See the
[self-hosted upgrade and rollback guide](../../docs/releases.md#updating-and-rolling-back-bot-avatars).

### Mascots in New Bot

Desktop filters mascots by name or role. Choosing a mascot does not apply a
job description or template instructions. When the server advertises
`visualOnlyAvatar`, Desktop sends that flag on creation with a catalog
avatar and onboarding. The conversation stores it on insert. Berga then
ignores the avatar when deriving the Bot's summary and capabilities, keeping
explicit routing preferences and connection signals. Older clients and
servers retain their existing behavior; no existing record is migrated.

Mexerica Engine uses its own onboarding instructions instead of the
coordination starter. Desktop disables that option for a known Engine target.
If the final binding reveals an Engine after coordination was requested,
creation pauses for the user to continue without coordination.

### Starters and onboarding

`docs/bot-starters.md` describes the design. Every Bot is an ordinary agent:
there is no primary/"chair" Bot or special coordination permission. The default
starter is discovery (asking about its purpose one question at a time); the
optional coordination starter establishes delegation, follow-up, reporting and
validation as its working style through sub-agent Tasks (`create_thread`,
`list_tasks`, `report_task`). Confirmed responsibilities are saved with the
`update_self` tool.

`startBotOnboarding` (`bot-onboarding.ts`) runs once, when the owner opens the new
Bot's private chat, and never wakes an existing Bot. The server validates the
owner, team and private single-Bot channel, then atomically claims the pending
introduction so concurrent calls do not duplicate it. `greetFromTask` lets a
Bot that a Task created greet its owner in their first private chat.

### Importing Bots

`lib/agent/bot-import/` imports Bots from an uploaded bundle validated against a
manifest schema with hard limits (100 MB upload, 500 MB expanded, 25 MB per file,
10 000 entries, a maximum compression ratio), with keys, names, instructions
and memories length-bounded. Routes are in `routes/agent/routes-bot-imports.ts`.

## Bot settings on Desktop

Open **Settings → Bot settings** to see each Bot's icon and assigned
computer, or an indication that no computer is selected. Selecting a Bot
opens its details inside Settings, not a conversation. Use **Bot settings**
to return to the list or **Open chat** when available to start chatting.

The editor reuses the Bot's details and access controls, including ownership
checks. **Where it runs** identifies the execution environment, while
**AI used** identifies the model.

### Connection permissions

Under the Bot's settings, **Connection permissions** lists each connection
the person manages, grouped by service. Each row offers the levels the
connection supports: none, read only, custom selected actions or all
actions. A connection that cannot tell its actions apart offers only none
or all. Choosing all actions for a whole service asks for confirmation
first. Services with many connections start closed, and search or a
not-yet-chosen filter narrows the list.

## Choosing an engine

The Bot editor can bind an eligible Bot to a verified profile on the owner's
computer. A switch requires explicit confirmation, checks the current owner,
device, connection and revision, and refuses work in progress, queued work
or pending approvals. Only that Bot changes. Its transcript stays intact
and the previous connection is retained for an explicit return.

If a profile was removed, recovery requires a live, verified replacement.
A temporarily offline computer alone is not grounds for replacing it.
Recovery does not silently select another provider. See
[embedded engine](../desktop/local-runtime.md#embedded-engine).

## Presence

`botPresence` (`bot-presence.ts`) gives every surface the same answer to "can
this Bot reply now?" without storing anything: `online`, `busy` (a turn is
running) or `offline` with a reason — `owner_removed`, `runtime_deleted`,
`runtime_disabled`, `computer_offline`, `sign_in_required` or `usage_limit`
(with a reset time when known).

### Connecting an external Grok Bot

For eligible accounts, **Connect external Bot** links the original Bot
rather than importing a copy. Its account and tools stay in Grok. The
original Bot checks for messages manually. Desktop distinguishes a private
chat from a directed group mention. Pausing the Bot in one group does not
pause the private chat. See [bridge availability](../operations/self-hosting-deployment.md#external-bot-bridge).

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
  once (`wakeAfterTurn`). A resent id is stored and announced once.
- `wakeChannelAgents` notifies every member agent except the author. A failed
  wake is logged and recorded as a failed reply so it can be retried.
- No counter stops agents from waking each other; the channel guidance given to
  agents tells them to post only when a message concerns them.
- `channel-wake.ts` delivers the notice: if the Bot's owner is already running a
  turn, the notice **steers** that turn; otherwise it queues and becomes its own
  turn. A queued notice keeps trying to steer for a bounded number of attempts
  (15 × 2 s). `withChannelPosts` embeds the posts the agent has not read into the
  notice, and marks them read only when the turn is handed over; a refused or
  failed turn gets the same posts again.

Tools that return a task, trigger or decision can supply a typed reference and
an inline link. Posts can attach the typed reference so clients that do not
render inline links can still display the referenced object. Object access is
checked for each viewer; a link does not grant access.

## Mentions and invites

`mentions.ts` resolves `@mentions`:

- `resolveMentions` narrows the ids the composer claims to the team's members and
  names them on the server, so stored metadata never carries client-supplied names.
- An agent's post has no chips; its `@Name` text is matched against the team.
- `noteMentions` sends each mentioned person a push and keeps an Inbox entry until
  they speak in that conversation (people who cannot reply there get the push only).
- `notePost` pushes a channel post to its mentions and, for an agent's post, to
  people watching the channel.
- `inviteToConversation` brings teammates into a shareable conversation on
  someone's behalf, with an entry so their Desktop announces the invite.
- A one-to-one Bot chat stays private. `channel_invite` cannot add people or
  Bots there, and the membership route refuses another Bot. Use `channel_create`
  for a separate group chat; the original conversation remains unchanged.

## Sessions and scheduled runs

A Bot can schedule checks on itself through loops. Each check has a cost and
the interval backs off between checks. Loops are controlled by the server
configuration and by the routes and tools that the repository checks for them.

When a scheduled follow-up reaches its end date, only the worker that
disables the trigger attempts to post a system note in the owner's language.
The target conversation must still exist, be unarchived and belong to the
same team. A failed note does not prevent the trigger from stopping.
See [follow-up notices](../operations/self-hosting-deployment.md#follow-up-notices).

Sessions in the Bots list organize session IDs into named, collapsible groups.
On Desktop, **New Session** sits beside the creation menu in the Bots heading.
An empty Session shows only its heading and count. Drag a Bot over the heading
to highlight the destination, then release to move it.
Drag a pinned Bot onto a Session or use **Move to**. Both paths
unpin the Bot so it appears in the destination. Dropping it on **No session**
also unpins it and removes its group assignment.
After **Move to** succeeds, the screen reader announces the Bot and its
destination once. A failed move shows an error instead of announcing success.
Desktop sends a revision with layout changes; refresh before retrying a conflict.
The agenda reads automation runs separately. Moving a session between groups
is not the same operation as rescheduling its trigger.

## Related

- Turn admission and queues: [Conversations, messages and turns](conversations-and-turns.md).
- The same Bot in Slack or Discord: [Chat platform integrations](chat-platform-integrations.md).
- Bot instructions and memory: [Memory, skills and instructions](memory-and-skills.md).
