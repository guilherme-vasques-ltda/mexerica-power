---
type: subsystem
title: Desktop agent chat and workspace UI
description: How Desktop runs a conversation — the renderer asks the main process to start a chat over IPC, the main process streams POST /agent/chat with reconnects and forwards events back; the chat column, composer, decision and approval cards, split-pane workspace, and the renderer's data-fetching, error-toast and i18n conventions.
tags: [desktop, chat, renderer, ipc, react, tanstack-query]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-17T19:13:07.276Z
sources:
  - id: openwiki-source-a0cc7a866c10df99385f11dc
    resource: repo://apps/backend/src/lib/agent/automation-input.ts
  - id: openwiki-source-31ef6b168a6071e2ae9aa0ce
    resource: repo://apps/backend/src/lib/agent/builtin-skills/skills/design-canvas/SKILL.md
  - id: openwiki-source-f48b76adddab363d3c4075e4
    resource: repo://apps/backend/src/lib/claude-code-preview/bash-terminal-evidence.ts
  - id: openwiki-source-9084b4e1d7ef023ccbe3f8bc
    resource: repo://apps/backend/src/lib/claude-code-preview/preview-agent-update.ts
  - id: openwiki-source-fd2c024880ad9cff8e6249a5
    resource: repo://apps/backend/src/lib/designs/review.ts
  - id: openwiki-source-802211ce4d872a7cbcacce59
    resource: repo://apps/backend/src/mexerica/approval-edit.test.ts
  - id: openwiki-source-90b58fe5937b1359cf5ddafd
    resource: repo://apps/backend/src/mexerica/entity-ref-changes.ts
  - id: openwiki-source-f71f6b4b0c791a3982d44922
    resource: repo://apps/backend/src/mexerica/turn-guards/frames.ts
  - id: openwiki-source-ac132517b8e3af2ca7208a2e
    resource: repo://apps/backend/src/mexerica/turn-guards/repeat-detector.ts
  - id: openwiki-source-9789b513aaa2ce062e32648d
    resource: repo://apps/backend/src/mexerica/turn-guards/repeated-failures.ts
  - id: openwiki-source-4585dc5453cb1c350f94ae47
    resource: repo://apps/backend/src/routes/agent/chat-preview-repeat.test.ts
  - id: openwiki-source-dd68480dad0f4b5449c7cce0
    resource: repo://apps/backend/src/routes/agent/chat-preview-turn.ts
  - id: openwiki-source-8f85437271bfa5308fae01d6
    resource: repo://apps/backend/src/routes/agent/trigger-run-execute.ts
  - id: openwiki-source-838650e62104cee8d5d4401d
    resource: repo://apps/backend/src/routes/architecture-diagrams.test.ts
  - id: openwiki-source-80e4ec3e11b72bce1609c491
    resource: repo://apps/backend/src/routes/design-review.test.ts
  - id: openwiki-source-2bbf672b11231c15df4bf505
    resource: repo://apps/desktop/CLAUDE.md
  - id: openwiki-source-aad65489ec34dc1148da15ec
    resource: repo://apps/desktop/electron/agent/chat-attempt.ts
  - id: openwiki-source-d658417c9bfeb5508054d015
    resource: repo://apps/desktop/electron/agent/chat-shared.ts
  - id: openwiki-source-de5aa7c01a99e6d09156d218
    resource: repo://apps/desktop/electron/agent/chat.ts
  - id: openwiki-source-18b01fa2b9eddf1d6ca6b164
    resource: repo://apps/desktop/electron/fileTransfer/upload-progress.ts
  - id: openwiki-source-34f138ecaa481b82efb1ced9
    resource: repo://apps/desktop/electron/main/channels-agent.ts
  - id: openwiki-source-d998beae845a0b6e5ce44728
    resource: repo://apps/desktop/electron/mexerica/computer-wait-files.test.ts
  - id: openwiki-source-83f837cd4d5c72d87bca21e9
    resource: repo://apps/desktop/electron/mexerica/offline-outbox-channels.ts
  - id: openwiki-source-48ef052efdd9ed0de5b61772
    resource: repo://apps/desktop/electron/mexerica/offline-outbox.ts
  - id: openwiki-source-8842a36f34d98d0d2d7c6b8d
    resource: repo://apps/desktop/electron/preload-parts/api-agent.ts
  - id: openwiki-source-d29463659da4d45f58bf006d
    resource: repo://apps/desktop/electron/project-workspaces/worktrees.test.ts
  - id: openwiki-source-2244d0526570d160ca63aa56
    resource: repo://apps/desktop/src/activeCanvas.test.ts
  - id: openwiki-source-24e3fa90942cb1ec3cd8ae68
    resource: repo://apps/desktop/src/app/workspace/linkNavigation.test.ts
  - id: openwiki-source-07dbd6791b121d85f4520908
    resource: repo://apps/desktop/src/architecture/mapProtocol.test.ts
  - id: openwiki-source-ea755fc47240f79905146660
    resource: repo://apps/desktop/src/architecture/mapProtocol.ts
  - id: openwiki-source-7a3f92f5c32d058e04b54d5d
    resource: repo://apps/desktop/src/components/agent/artifacts/ArtifactFrame.test.tsx
  - id: openwiki-source-bc58d051d1d0e4c07d4ad7a5
    resource: repo://apps/desktop/src/components/agent/artifacts/artifactSandbox.test.ts
  - id: openwiki-source-38cbfbd20ad0d9bc182e7a0f
    resource: repo://apps/desktop/src/components/agent/panel/Composer.test.tsx
  - id: openwiki-source-7b287d1be44b132aa42c4b1d
    resource: repo://apps/desktop/src/components/agent/panel/attachmentBatch.ts
  - id: openwiki-source-5c733fa8f90c41ec2a39307b
    resource: repo://apps/desktop/src/components/agent/panel/composerControls.tsx
  - id: openwiki-source-e11cbb4396f31adc1ab2c07a
    resource: repo://apps/desktop/src/components/agent/panel/dispatchTurn.test.ts
  - id: openwiki-source-8bde6d9a51c7c757f584b6ce
    resource: repo://apps/desktop/src/components/agent/panel/dispatchTurn.ts
  - id: openwiki-source-99785e457e01832f6783d504
    resource: repo://apps/desktop/src/components/agent/panel/queuedAutoSend.ts
  - id: openwiki-source-a137d01ceced21b456197a55
    resource: repo://apps/desktop/src/components/agent/panel/status.test.ts
  - id: openwiki-source-9d0825b858db43e482b08e2a
    resource: repo://apps/desktop/src/components/agent/panel/status.ts
  - id: openwiki-source-1f2be12cf9b77df83a2b362a
    resource: repo://apps/desktop/src/components/agent/panel/useConversationOpen.test.ts
  - id: openwiki-source-6625c22620720f98eeb6ee55
    resource: repo://apps/desktop/src/components/agent/panel/useTextStreaming.ts
  - id: openwiki-source-0ef1148b4fdd1da08743eccc
    resource: repo://apps/desktop/src/components/channels/botEarlierChat.test.ts
  - id: openwiki-source-411dd5ea06287295527493df
    resource: repo://apps/desktop/src/components/channels/botEarlierChat.ts
  - id: openwiki-source-e3f516267864c67e7cd970a0
    resource: repo://apps/desktop/src/components/channels/botPresenceRuntime.test.ts
  - id: openwiki-source-53e300431cbbb78a0982feaa
    resource: repo://apps/desktop/src/components/channels/canChangeGroupPhoto.ts
  - id: openwiki-source-9963ed045c9ac3b69cedbec2
    resource: repo://apps/desktop/src/components/channels/chatBubble.test.ts
  - id: openwiki-source-1641daa2427560cfabc3e7b9
    resource: repo://apps/desktop/src/components/channels/failedReplyReason.ts
  - id: openwiki-source-cdde052e214c623ba6cdba59
    resource: repo://apps/desktop/src/components/channels/toolApprovals.test.ts
  - id: openwiki-source-0193b9c5bf62da40c7280a6b
    resource: repo://apps/desktop/src/components/channels/useBotComposerControls.test.tsx
  - id: openwiki-source-79aebb0b389f7a51cb0cae3e
    resource: repo://apps/desktop/src/components/channels/useBotTaskEntry.ts
  - id: openwiki-source-80a28c48a400c19df88af21e
    resource: repo://apps/desktop/src/components/channels/useStickToBottom.test.tsx
  - id: openwiki-source-b0f25b3a3fddf128142efc97
    resource: repo://apps/desktop/src/components/channels/useStickToBottom.ts
  - id: openwiki-source-2bf8bdc3cd244ff36578c819
    resource: repo://apps/desktop/src/components/session-search/useSearchResults.test.ts
  - id: openwiki-source-37f00a6007c5953a79399e47
    resource: repo://apps/desktop/src/components/sidebar/item-context-menu.test.tsx
  - id: openwiki-source-579c5c517780070532c9cf2d
    resource: repo://apps/desktop/src/design/review.test.ts
  - id: openwiki-source-2ce3b09b769a6052440469e7
    resource: repo://apps/desktop/src/i18n/languages.ts
  - id: openwiki-source-a488f0fd6bbd628af202fee4
    resource: repo://apps/desktop/src/lib/atlasLinkMention.test.ts
  - id: openwiki-source-14a4a8533bd8089ff8a3a8f8
    resource: repo://apps/desktop/src/lib/query/client.ts
  - id: openwiki-source-bdbbca9966eec9836f6b7fc9
    resource: repo://apps/desktop/src/lib/sessionHistory.test.ts
  - id: openwiki-source-64af8ba8697f5dc2ae0b29b0
    resource: repo://apps/desktop/src/lib/sessionHistory.ts
  - id: openwiki-source-425345c3261050d8305c60d7
    resource: repo://apps/desktop/src/lib/themeContrast.test.ts
  - id: openwiki-source-dec7921a4fd38584f607e515
    resource: repo://apps/desktop/src/mexerica/chat/CreatedItemLine.tsx
  - id: openwiki-source-a33bf987e1b566e5e88ff29d
    resource: repo://apps/desktop/src/mexerica/chat/approval-copy.test.ts
  - id: openwiki-source-1dd421506b825383af51c9c5
    resource: repo://apps/desktop/src/mexerica/chat/approval-copy.ts
  - id: openwiki-source-723981329afccef9041ca2ad
    resource: repo://apps/desktop/src/mexerica/chat/created-item.ts
  - id: openwiki-source-49615844b2f6d189d3083808
    resource: repo://apps/desktop/src/mexerica/chat/streamPacing.test.ts
  - id: openwiki-source-33a82ce2e31e232e9c89f3bb
    resource: repo://apps/desktop/src/mexerica/chat/streamPacing.ts
  - id: openwiki-source-2eb23066d029cc30c456377d
    resource: repo://apps/desktop/src/mexerica/chat/textStreaming.test.tsx
  - id: openwiki-source-ca249ad979eabbf8f272d6fd
    resource: repo://apps/desktop/src/mexerica/computer-wait/computer-wait.test.ts
  - id: openwiki-source-8b48d0bba4749e9995d53af9
    resource: repo://apps/desktop/src/mexerica/computer-wait/promote.ts
  - id: openwiki-source-59dabadd2d214f52b944d88c
    resource: repo://apps/desktop/src/mexerica/entity-refs/EntityList.tsx
  - id: openwiki-source-327745052834d3f4243d3da4
    resource: repo://apps/desktop/src/mexerica/entity-refs/order.ts
  - id: openwiki-source-3ec237ab8ea9df6fb559f51e
    resource: repo://apps/desktop/src/mexerica/files/OfflineDeliveryLab.tsx
  - id: openwiki-source-ce2552a03ece598d29d2f3b8
    resource: repo://apps/desktop/src/mexerica/files/offline-delivery-model.ts
  - id: openwiki-source-cbd2aa43a378bef04473318b
    resource: repo://apps/desktop/src/mexerica/gmail-review/GmailReviewCard.test.tsx
  - id: openwiki-source-5b131a204a77be458902b4d0
    resource: repo://apps/desktop/src/mexerica/home/BotSubtasks.test.tsx
  - id: openwiki-source-6b94c9e11d4ec3b07c214121
    resource: repo://apps/desktop/src/mexerica/home/BotSubtasks.tsx
  - id: openwiki-source-dd6f2b08d79c334963afc0eb
    resource: repo://apps/desktop/src/mexerica/home/bot-subtasks.ts
  - id: openwiki-source-6101838c3e872aef439928ec
    resource: repo://apps/desktop/src/mexerica/plugins/PlanApproval.tsx
  - id: openwiki-source-f8c74cd7c8b521a1dd88f197
    resource: repo://apps/desktop/src/mexerica/plugins/PlanRow.test.tsx
  - id: openwiki-source-7fb3aefe76cff2d719b6cc49
    resource: repo://apps/desktop/src/mexerica/plugins/PlanRow.tsx
  - id: openwiki-source-de84ca652a24a64e2dffe08c
    resource: repo://apps/desktop/src/mexerica/plugins/ProviderMark.tsx
  - id: openwiki-source-5c90e60fc033b4816531d713
    resource: repo://apps/desktop/src/mexerica/plugins/ServiceCard.tsx
  - id: openwiki-source-8e955e5a9f48b5da23e7e3f4
    resource: repo://apps/desktop/src/mexerica/plugins/chatPlanRows.tsx
  - id: openwiki-source-f11179956271d8fe43cad94e
    resource: repo://apps/desktop/src/mexerica/plugins/plan-preview.test.tsx
  - id: openwiki-source-a964fc11b058b2fa27e54d42
    resource: repo://apps/desktop/src/mexerica/project-workspaces/WorktreeActions.test.tsx
  - id: openwiki-source-fb0c10dcf560a105b4dd2acc
    resource: repo://apps/desktop/src/mexerica/project-workspaces/WorktreeSelector.test.tsx
  - id: openwiki-source-48200ac08cfda0a8a7cd12ba
    resource: repo://apps/desktop/src/mexerica/projects-area/CaptainChat.tsx
  - id: openwiki-source-3535b3f61e35d1a994405de7
    resource: repo://apps/desktop/src/mexerica/projects-area/CapyTaskActions.tsx
  - id: openwiki-source-a936648ad6683fc84964913e
    resource: repo://apps/desktop/src/mexerica/projects-area/GroupView.tsx
  - id: openwiki-source-f0d6a7ea0ff81d59ba8c8f0f
    resource: repo://apps/desktop/src/mexerica/projects-area/ProjectsPage.test.tsx
  - id: openwiki-source-e79436c675fcf85fafbd4110
    resource: repo://apps/desktop/src/mexerica/projects-area/captain-chat.test.tsx
  - id: openwiki-source-af0c6467c506629b79b52ad5
    resource: repo://apps/desktop/src/mexerica/projects-area/group-ask.test.tsx
  - id: openwiki-source-9efb6baa460d989059578037
    resource: repo://apps/desktop/src/mexerica/projects-area/model.test.ts
  - id: openwiki-source-9b234857182d6200dfad9cc8
    resource: repo://apps/desktop/src/mexerica/projects-area/next-action.test.tsx
  - id: openwiki-source-fb1f61926d940dc7c54af373
    resource: repo://apps/desktop/src/mexerica/projects-area/task-actions.test.tsx
  - id: openwiki-source-92f58db82a5341b9a41b52aa
    resource: repo://apps/desktop/src/mexerica/projects-area/useCaptainChat.ts
  - id: openwiki-source-64678db908c22a994d4dc73a
    resource: repo://apps/desktop/src/mexerica/projects-area/view-state.ts
  - id: openwiki-source-f37849bd5b7b6145e30ce3f7
    resource: repo://apps/desktop/src/mexerica/projects-area/views.test.tsx
  - id: openwiki-source-35a3aaf41697535b8095a960
    resource: repo://apps/desktop/src/mexerica/projects-area/views.tsx
  - id: openwiki-source-d4274d7dc6ede9a83e047558
    resource: repo://apps/desktop/src/mexerica/projects/area-row.test.ts
  - id: openwiki-source-caada99c9df1bbc71d123f2c
    resource: repo://apps/desktop/src/mexerica/settings/AppearanceParts.tsx
  - id: openwiki-source-a97d0ea3266f26aab53e5f80
    resource: repo://apps/desktop/src/mexerica/settings/catalog.test.ts
  - id: openwiki-source-04b9334d838c4b34074d80f9
    resource: repo://apps/desktop/src/mexerica/settings/catalog.ts
  - id: openwiki-source-83f10d9cc679e95585934406
    resource: repo://apps/desktop/src/mexerica/theme/StylePicker.test.tsx
  - id: openwiki-source-4da64b1a648b2c18b9943db2
    resource: repo://apps/desktop/src/mexerica/theme/classic.test.ts
  - id: openwiki-source-6686f13d921d8ff1c22b1300
    resource: repo://apps/desktop/src/mexerica/theme/lightPalette.ts
  - id: openwiki-source-b539a1687a4003ae1bf84043
    resource: repo://apps/desktop/src/mexerica/theme/states.css
  - id: openwiki-source-6bdc5ccc5bd2e58e34159f21
    resource: repo://apps/desktop/src/mexerica/theme/states.test.ts
  - id: openwiki-source-b3c72cb113bf556cbe698c3c
    resource: repo://apps/desktop/src/mexerica/theme/style.test.ts
  - id: openwiki-source-ae64397b7390479a85425427
    resource: repo://apps/desktop/src/mexerica/theme/style.ts
  - id: openwiki-source-4395f0e7b0fd1805254f3bfd
    resource: repo://apps/desktop/src/mexerica/turn-failure/interruption.test.ts
  - id: openwiki-source-aad2dce1948e5a576278302b
    resource: repo://apps/desktop/src/mexerica/turn-guards/TurnGuardNotice.tsx
  - id: openwiki-source-e16df3f78dc7a36d41a6aa0a
    resource: repo://apps/desktop/src/mexerica/turn-guards/turnGuards.test.ts
  - id: openwiki-source-10856c8f2aa43c12e718f541
    resource: repo://apps/desktop/src/mexerica/voice/BotAccessNotice.test.tsx
  - id: openwiki-source-515317a553e6d31d943bee36
    resource: repo://apps/desktop/src/mexerica/voice/VoiceMark.test.tsx
  - id: openwiki-source-ffcc88d757ad3cd5e2437eea
    resource: repo://apps/desktop/src/mexerica/voice/suspended-control.ts
  - id: openwiki-source-0da79354c2a8ddaf872a4f2c
    resource: repo://apps/desktop/src/mexerica/voice/voice-mark.test.ts
  - id: openwiki-source-4566505ad5c623987e7729ad
    resource: repo://apps/desktop/src/mexerica/voice/voice-mark.ts
  - id: openwiki-source-e603eb5e987a390974bdbb5f
    resource: repo://apps/runtime/image/claude-agent-acp/package.json
  - id: openwiki-source-57b0d0f3a3d271bdd7b9b887
    resource: repo://scripts/e2e/computer-wait-scenarios.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop agent chat and workspace UI

The Desktop chat is split across Electron's processes (see
[Electron architecture](electron-architecture.md)):

- the **main process** (`apps/desktop/electron/agent/`) owns the network: it
  holds the signed-in account, calls the backend and streams turns;
- the **renderer** (`apps/desktop/src/`) draws the workspace and talks to the
  main process only through the preload bridge.

## Starting and streaming a turn

```mermaid
sequenceDiagram
  participant R as Renderer (Composer)
  participant P as Preload (api-agent)
  participant M as Main (agent/chat.ts)
  participant B as Backend
  R->>P: agent.start({streamId, sessionId, messages, ...})
  P->>M: ipc invoke 'agent:start'
  M->>B: POST {account.api}/agent/chat (SSE)
  B-->>M: run frames
  M-->>R: 'agent:event' {streamId, event}
  Note over M,B: on a drop: reconnect with resumeFrom<br/>(backoff 500 ms → 5 s, ≤ 20 attempts)
  M-->>R: 'agent:event' {type: 'end'}
```

- `agent:start` (`electron/main/channels-agent.ts`) calls `startChat`
  (`electron/agent/chat.ts`). If it throws, the main process sends an `error`
  event followed by `end`, unless the window is already gone.
- `chat-attempt.ts` performs `fetch(`${account.api}/agent/chat`)` with the
  account's token — the endpoint and token are read together from the account
  context (see [endpoint selection](api-endpoint-and-sign-in.md)).
- `chat-shared.ts` defines the reconnect policy: exponential backoff from 500 ms
  to 5 s, at most 20 attempts, resuming with `resumeFrom` at the last frame
  received so nothing is lost or duplicated (the backend's run replay is
  described in [Conversations and turns](../backend/conversations-and-turns.md#runs-and-streaming)).
- Every stream event is forwarded on the `agent:event` IPC channel, which the
  preload exposes as a subscription (`electron/preload-parts/api-agent.ts`).
- Stops (`chat-abort.ts`), queued messages (`conversation-queue.ts`), decisions
  and tool approvals (`decisions.ts`, `agent:resolveDecision`,
  `agent:decideToolApproval`), session configuration (model, effort, mode),
  participants, memories, triggers and client-side tools (`client-tools.ts`,
  `local-exec.ts`) are further main-process modules re-exported from
  `electron/agent.ts`.

Stream tracing (`traceStream`) pairs renderer and main-process events so a turn
swallowed by the IPC hop can be told apart from a backend failure.

### Text streaming

Desktop batches incoming text for one 16 ms render tick rather than animating
each character. An unfinished trailing Markdown link or emoji can wait for
the next chunk. Ending a turn flushes all remaining text within one tick.
Stopping, pausing or hiding the window flushes immediately. Hidden windows
bypass the timer. Concurrent streams stay separate and tool events keep
their position relative to the text.

### Plain tool and approval lines

Tool calls, approval requests and items created during a turn are shown in
plain language. The approval copy names the action and its scope rather than
the raw tool identifier. A single-line tool entry still counts as activity, so
it is not hidden as a quiet step.

### Repeated and quiet tool calls

Desktop shows a notice next to **Stop** when a tool repeats the same
arguments three or six times in one turn. When the server attributes the input
to a routine or a delegated Task, the same notice appears once after three
consecutive, non-overlapping calls to the same tool return the same failure
with distinct inputs. Human input, including a queued decision answer, keeps
only the identical-input notices. The turn continues after either notice.

For Claude Code Bash, the observer requires a complete terminal output within
its size limit and a matching reported failure exit code. Incomplete output,
delta-only streams, native Codex commands without a stable tool identity, and
calls that overlap their still-pending native subagent call stay outside this
observation. The notice carries the call ID and count. A separate quiet
indicator shows how long a running tool has gone without progress. These states
belong to the current stream. See the
[runtime deadlines](../backend/acp-runtime-bridge.md#connecting).

## The conversation UI

The chat can show a [saved approval card](../backend/conversations-and-turns.md#decisions-and-approvals)
after the live tool wait ends. A final card state takes precedence over
an older runtime event. Sending text leaves card closure to the server.

The composer keeps message controls inside the card and session choices
below it. A callable conversation shows the call button beside dictation.
Inbox replies keep dictation and submit together without creating a new
session. A channel can show the active runtime without offering to move it.
Offline, the person can explicitly queue text; a draft with attachments
stays local.

### Voice messages and suspended Full Access

Desktop distinguishes a spoken message from work handed over by another
conversation. Missing or incomplete server marks produce no label. For a
request that did not run, the interruption code takes precedence over the
server's wording.

The panel and Bot settings show the saved switch even while Full Access is
[suspended](../backend/conversations-and-turns.md#explaining-a-suspended-switch),
so the owner can turn it off. Readers also see the notice. Desktop suggests
typing only when the server says this will help. Copying or editing a
suspended conversation uses the effective mode, Auto, not the saved switch.
On the Bot page, a failed change restores both the previous switch position
and the suspension notice. Readers see the explanation without a control.

### Conversation controls

`src/components/agent/panel/` holds the chat surface: `Conversation`,
`ChatColumn`, `AssistantMessage` (text, reasoning and tool-call cards),
`Composer` (with voice dictation, file drop and mentions), model and effort
menus, `DecisionOptions`/`ChoiceCard` for questions an agent asks with
`request_user_decision`, `AuthorizationActions` and `PermissionGrantCard` for
approvals, computer and connect cards, failure rows and a jump-to-latest
button. `src/components/agent/` adds avatars, presence tags, sharing and
participant controls, the journal timeline and artifacts.

### Workspace and split panes

`src/app/workspace/` lays out the window: a tab strip, a sidebar of Bots, Tasks
and channels, and **split panes** (`WorkspaceSplits.tsx`, `PaneGrip.tsx`,
`SplitDropOverlay.tsx`). ⌘D splits side by side and ⌘⇧D top and bottom; a chat
dragged from the sidebar onto a pane edge opens there. Pane types include agent
sessions, the built-in browser and the infrastructure views (see
[Infrastructure panes](infrastructure-panes.md)). Workspace layout is persisted
per account (`workspacePersistence.ts`).

### Conversation worktrees

For a local project, choose the current folder, a new branch or an unbound
worktree. Remote selection is unavailable. The badge shows the branch,
distance from the base and local changes. An incomplete rebase shows
conflicting paths and blocks integration and removal. A clean integration
fast-forwards the verified base. Review pending changes, including ignored
files, before discarding; a changed file invalidates the confirmation.
See [project commands](electron-architecture.md#project-commands).

## Recent conversations in search

Desktop shows local visits immediately, then refreshes the list in place
from the [server history](../backend/data-model-and-persistence.md#recent-conversations).
The first sync imports existing visits once per account and workspace.
If an older server lacks the route, Desktop keeps the local history.

Offline visits and removals survive a restart. Desktop replays them on
reconnection, confirming removals in batches of up to 20. Windows share a
revision so a late response cannot overwrite a newer confirmed visit.
Missing or inaccessible conversations drop out of search history.

## Renderer conventions

**Appearance** lets the person choose a style independently of light or dark
mode. Mexerica is the default. Classic uses Porcelain in light mode and
Graphite in dark mode. Desktop applies the saved choice before first paint.
If storage refuses a change, the window still applies it and warns that it
could not be saved.

In **Settings → You → Appearance**, **Bot reactions and emoji** appears
below the style controls. Teams with Berga enabled also see **Notices and
focus** above the reaction settings. Neither is a separate sidebar entry.
Searching for “quiet hours” or “emoji” finds Appearance, and older links
open the corresponding subsection.

Mexerica Light overrides the shared light palette with pale gray surfaces
and white sheets. Task and Bot chats use peach outgoing message bubbles.
These overrides do not apply to Classic or dark mode. Contrast tests cover
chat text, sidebar states and keyboard focus.

Projects and Plugins use separate theme colors for state labels and graphics.
Contrast tests check task text across resting, hovered and selected states
at 4.5:1 and drop target outlines at 3:1. Plugin cards use local provider
monograms, marked decorative when the service name is already shown.

`apps/desktop/CLAUDE.md` sets rules that tests enforce:

- **Components**: prefer Base UI (`@base-ui/react`), then existing components in
  `src/components/ui/`. Native controls are never restyled in a view — dropdowns
  use `AppSelect`, toggles `Switch`, actions `Button`, dialogs `Modal`;
  `primitiveGuard.test.ts` fails on a raw `<select>`, `role="switch"` or a
  filled rounded `<button>`.
- **Errors**: user-facing errors go through the global toast
  (`src/components/ui/toast.ts`), never inline. Caught errors use
  `toast.apiError(title, err)`, which only shows backend-authored business errors
  (`{code, message}`) and reports network or unexpected errors to PostHog instead;
  `toast.error` is only for hand-written messages. `toastErrorGuard.test.ts`
  fails if a toast description is built from a caught error.
- **Data fetching**: backend reads use **TanStack Query**. The client
  (`src/lib/query/client.ts`) retries a read once and only when it got no answer
  (not on a timeout or a backend-written refusal), never retries writes, marks
  data stale after 30 s, does not poll in a hidden window and refreshes on focus.
  Keys come from `queryKeys` (`src/lib/query/keys.ts`) and start with their scope
  (`['team', teamId, …]`), and each domain exports `queryOptions` helpers. Streams
  (agent SSE, WebSockets, Kubernetes watches, terminals) and local IPC stay
  outside the query cache.
- **i18n** (`src/i18n/`): English plus Traditional and Simplified Chinese,
  Japanese, Korean, Thai, Indonesian, Spanish, Brazilian Portuguese and French. The mobile apps reuse these
  translations.

## Maps and Screens

Maps describe process steps, owners, decisions and handoffs. Screens let
the team try a journey with fictional data. A mention and its corresponding
link open the same team document. Select a step or screen before sending a
request: Desktop captures the selection from the active tab before upload,
so switching tabs does not change a [queued request](../backend/conversations-and-turns.md#visual-context).

Desktop prefers `mapOps` and uses a full snapshot only when the server
explicitly advertises `conditionalPut`. Both require the loaded `updatedAt`
revision. Without either capability the map is read-only. If a server rolls
back and its revision endpoint disappears, Desktop falls back to reading the
map, never to an unconditional write.

Screen simulations handle clicks locally. They do not open browser tabs,
submit real orders or activate services. These restrictions apply to
simulations, not to every [live artifact](electron-architecture.md#live-artifacts).

### Testing and approving a step

In a map's **Steps** list, link a screen and test each labeled path,
including failure and recovery. Typing in a field does not advance the
simulation. **Review screen** lets a signed-in team editor compare the
last approved version, comment and edit text or buttons. Changing the
screen, destinations, step owner or outcomes requires review again.
Moving a node without changing the process does not.

An implementation request references the exact approval, step and acceptance
criterion. Reopening an old task must not substitute a newer approval.
If the approval or linked step is stale, request review again. Approval
does not authorize publishing or starting an automation.

## Waiting for a computer

When the server advertises computer wait version 3, Desktop can offer to
hold a send for an offline computer, including the first message with
attachments. The sender can also switch an eligible queued message to
waiting without losing its place. The countdown uses server time.
This [server-side wait](../backend/conversations-and-turns.md#waiting-for-an-offline-computer)
is distinct from saving a local draft when Desktop cannot reach the server.

## Desktop uploads and offline messages

In an existing conversation, a per-file upload streams progress and shows a distinct
confirmation phase. Cancelling or retrying one file does not transfer an already
confirmed, unexpired sibling again. The local offline queue is separate from the
server queue, stores text drafts with operating-system encryption, and scopes them
to the hub, signed-in account, team and conversation on the device. Delivery starts
with the saved message id. If the receipt is uncertain, the app checks server
history and the server queue instead of sending a fresh copy. A separate laboratory
projects the same file and queue cards into a simulated flow for first messages and
reloads. It checks an uncertain attachment rather than issuing fresh writes, and
reselects an expired attachment only before admission and for the same content. The
lab is not mounted by the app.

Taking back a message held by a usage limit does not show that refusal as a
new failure, even if the runtime reports it after the queue changes. A different
failure or runtime epoch is evaluated normally.

Desktop recognizes an insufficient provider balance as a distinct failure
and displays **Usage limit reached** without the provider's request ID.
Mentioning the same words in ordinary tool output does not trigger this
classification.

## Live cards in channel posts

A post may reference several objects. Desktop lists pending questions accessible
to the viewer first, then overdue tasks, then the rest in their original order.
Three are visible before expansion. Changes to referenced objects refresh their
state without requiring the author to post a new message.

## Previous history in a Bot chat

When a Bot chat is empty and the viewer may open the Bot's task, Desktop
can link to messages already in that task. This also covers a task made
into a Bot: a naming turn no longer hides the existing history.

The Bot chat can explain why the last reply failed without blocking the next
message. The owner of an internal group chat can open the same photo picker
from the chat row or the header.

The channel scroller reads the current position before following live posts:
a reader who already scrolled up stays there even if the scroll event has
not been delivered yet.

## Bot sub-tasks

In **Tasks**, expand **Bot sub-tasks** to open a visible task nested under
a Bot. The list starts collapsed, identifies the originating Bot and marks
tasks waiting for the person. It reuses the visible Bots section, excluding
channels and Bots themselves, so it does not expose hidden conversations or
create another task.

## Project task actions

When a native task is waiting for exactly one kind of input, its card
offers **Answer question**, **Sign in** or **Review approval**. The action
opens the task conversation rather than approving or answering on the
board. The card shows the kind of request, not the question or proposed
operation. Imported tasks and tasks with multiple or unknown reasons keep
the generic **Reply** action while waiting.

The project list hides zero counts. In a group, select the waiting count
to show only work needing your attention. Clearing the filter restores all
tasks. The filter reflects live changes and reports when nothing is left;
groups with no waiting tasks do not offer it. On the status board each
card keeps its accessible state without repeating the column heading.

Projects appears above waiting and recent tasks. A request started from a
[project group](../backend/memory-and-skills.md#personal-project-groups) sends
both the project and group identifiers. Open your own running task to give
it another instruction without stopping it. A refused instruction is not
shown as sent. Stopping requires confirmation. Other people's tasks and
inactive tasks offer only the conversation link.

For Capy, the task dialog lists only plans that sent work to the selected
conversation, newest first. Use the plan card to propose an instruction,
stop or continuation. If a turn ends without a reply, Desktop translates
the interruption message into the app language.

### Captain side chat

When the server advertises `captainChat`, a linked project can open its
[Capy Captain conversation](../backend/integrations-and-credentials.md#captain-conversations)
beside the project. Captains waiting for a reply appear first, with the
pending question above plain-text messages. Each Captain keeps a separate
draft. Review the recipient and text before sending; stopping a reply
requires confirmation.

Desktop shows when Capy data was last read if a refresh fails. The open
chat checks for new messages every five seconds initially, doubling the
delay up to a minute when nothing changes. Polling pauses while the window
is hidden. The stop action is available while the Captain works on the
latest message, even before the status catches up.

## Gmail review card

The conversation owner can send the proposed message as written, edit
the subject and body before sending, or reject it. The recipient is fixed.
Rejection sends nothing. A pending card is not a receipt. Desktop shows
the latest outcome and indicates when more proposals are waiting.

## Development plans in Bot chat

A draft explicitly says nothing has been sent. If a step has no authorized
recipient, the field and confirmation area explain what is missing. Repeated
clicks or Enter presses submit only once. Long identifiers appear under
**Details** rather than in the collapsed row.

In the private chat of a Bot the person owns, only a draft waiting for
confirmation stays above the composer. Sent, completed and cancelled plans
appear as collapsed rows in the conversation. Expand a row to inspect the
plan. Other chats get neither the pinned card nor these rows. See
[development plugins](../backend/integrations-and-credentials.md#development-plugins)
for the approval rules.
