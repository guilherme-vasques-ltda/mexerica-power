---
type: architecture
title: System overview
description: How the Mexerica backend, Desktop, agent runtimes, mobile apps and CLI fit together, and the path one agent turn takes from a client message to a runtime and back.
tags: [architecture, overview, agent-turn, acp]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:10:02.233Z
sources:
  - id: openwiki-source-59df317e89c1892d57549540
    resource: repo://apps/android/app/src/main/java/ai/nuphos/android/data/AgentChatApi.kt
  - id: openwiki-source-18ea51f591fdac987766ed92
    resource: repo://apps/backend/src/config/mexerica-personal-areas.test.ts
  - id: openwiki-source-4465b58482dd9155464f2b85
    resource: repo://apps/backend/src/config/mexerica-shared-tasks.test.ts
  - id: openwiki-source-09ae6d9dcc614806593e4c27
    resource: repo://apps/backend/src/config/mexerica-shared-tasks.ts
  - id: openwiki-source-e244492577f3b4d92fb23619
    resource: repo://apps/backend/src/config/mexerica-support-tickets.ts
  - id: openwiki-source-db55fb884fc416664bb28299
    resource: repo://apps/backend/src/index-app.ts
  - id: openwiki-source-78369e1a6b03f9e3861b48e2
    resource: repo://apps/backend/src/lib/claude-code-preview/openab-acp-connect.ts
  - id: openwiki-source-349afaad567912d44edc1a0d
    resource: repo://apps/backend/src/mexerica/area-preferences/routes.mongo.test.ts
  - id: openwiki-source-cea03329499064efde729311
    resource: repo://apps/backend/src/mexerica/area-preferences/store.ts
  - id: openwiki-source-7c9f476566def309c697869c
    resource: repo://apps/backend/src/mexerica/berga/agent-queues-tool.test.ts
  - id: openwiki-source-ccb6a9bf7e9b99088db4dc2e
    resource: repo://apps/backend/src/mexerica/berga/agent-queues.test.ts
  - id: openwiki-source-985b8d21d6caeb0fa2b8fdcb
    resource: repo://apps/backend/src/mexerica/berga/always-loaded.ts
  - id: openwiki-source-97d7dc3d09a88319801cb00c
    resource: repo://apps/backend/src/mexerica/berga/autonomy.ts
  - id: openwiki-source-515a8735f89a6b364e936ec1
    resource: repo://apps/backend/src/mexerica/berga/autopilot-audit.ts
  - id: openwiki-source-60ab42cd0a82465c1ca86826
    resource: repo://apps/backend/src/mexerica/berga/autopilot-auto-policy.ts
  - id: openwiki-source-4ee72589cf4786bd115f4f52
    resource: repo://apps/backend/src/mexerica/berga/autopilot-auto-question.test.ts
  - id: openwiki-source-b80707788e4e30e8e8ce0321
    resource: repo://apps/backend/src/mexerica/berga/autopilot-auto-question.ts
  - id: openwiki-source-446f635f2fd4957faed4cf70
    resource: repo://apps/backend/src/mexerica/berga/autopilot-auto.test.ts
  - id: openwiki-source-a835bb262c469e49d0bb866b
    resource: repo://apps/backend/src/mexerica/berga/autopilot-auto.ts
  - id: openwiki-source-4561edc4ab22b0faef8854c5
    resource: repo://apps/backend/src/mexerica/berga/autopilot-block-threshold.ts
  - id: openwiki-source-dc4f418368ae175a48a5e05d
    resource: repo://apps/backend/src/mexerica/berga/autopilot-deliver.test.ts
  - id: openwiki-source-c97a3e7cb500db60ff69d7de
    resource: repo://apps/backend/src/mexerica/berga/autopilot-deliver.ts
  - id: openwiki-source-c48168728306e4d92e81adac
    resource: repo://apps/backend/src/mexerica/berga/autopilot-gate.ts
  - id: openwiki-source-4431a3ac70ed2717949015f4
    resource: repo://apps/backend/src/mexerica/berga/autopilot-owner-span.ts
  - id: openwiki-source-546f1a0c5a4f69c6485ca451
    resource: repo://apps/backend/src/mexerica/berga/autopilot-rules-policy.ts
  - id: openwiki-source-a647869fd7b99a922a06aa05
    resource: repo://apps/backend/src/mexerica/berga/autopilot-rules.test.ts
  - id: openwiki-source-483f1fdb5eec3bdf4ffdb0e2
    resource: repo://apps/backend/src/mexerica/berga/autopilot-scheduler.test.ts
  - id: openwiki-source-5e50cd6287a3b25f5a9a0d33
    resource: repo://apps/backend/src/mexerica/berga/autopilot-settings-policy.ts
  - id: openwiki-source-65991d0f7ab25d2cd417771c
    resource: repo://apps/backend/src/mexerica/berga/autopilot-turn-tools.ts
  - id: openwiki-source-916d2fcd0532420e4391e8c8
    resource: repo://apps/backend/src/mexerica/berga/autopilot.test.ts
  - id: openwiki-source-1e507eeec5d003a63f435663
    resource: repo://apps/backend/src/mexerica/berga/autopilot.ts
  - id: openwiki-source-70ada000ecd457eaa8d6fca6
    resource: repo://apps/backend/src/mexerica/berga/brief.ts
  - id: openwiki-source-68e947b83661112c411cfcd1
    resource: repo://apps/backend/src/mexerica/berga/dispatch-claims.ts
  - id: openwiki-source-61af1844184c0a75370e6ed1
    resource: repo://apps/backend/src/mexerica/berga/dispatch-pause.ts
  - id: openwiki-source-0eed01c9ebec6d3e8740e63a
    resource: repo://apps/backend/src/mexerica/berga/dispatch-reads.ts
  - id: openwiki-source-f3fbac13ada88ff813f4819e
    resource: repo://apps/backend/src/mexerica/berga/dispatch-slots.ts
  - id: openwiki-source-055c40cad3ea217211c3de64
    resource: repo://apps/backend/src/mexerica/berga/dispatch-store.ts
  - id: openwiki-source-b3a555d1e473cc8fd4d6771f
    resource: repo://apps/backend/src/mexerica/berga/dispatch.mongo.test.ts
  - id: openwiki-source-f758b852e3a069948e130fab
    resource: repo://apps/backend/src/mexerica/berga/dispatch.ts
  - id: openwiki-source-658e0ea53ff28b13a3135f7b
    resource: repo://apps/backend/src/mexerica/berga/history-budget.ts
  - id: openwiki-source-587d93e89e4273f87ac57d8f
    resource: repo://apps/backend/src/mexerica/berga/history.mongo.test.ts
  - id: openwiki-source-b8de45cb8f9308ed9c00f657
    resource: repo://apps/backend/src/mexerica/berga/history.ts
  - id: openwiki-source-d080a23112d3402e41653ac6
    resource: repo://apps/backend/src/mexerica/berga/identity.mongo.test.ts
  - id: openwiki-source-3c19740d0bb6c815a88e1c4e
    resource: repo://apps/backend/src/mexerica/berga/identity.ts
  - id: openwiki-source-c7704238691b9619ef6ce1ec
    resource: repo://apps/backend/src/mexerica/berga/name.test.ts
  - id: openwiki-source-40044cdf3493b1a77ec286a9
    resource: repo://apps/backend/src/mexerica/berga/permission.ts
  - id: openwiki-source-0ab25c812af094f9ce241fc3
    resource: repo://apps/backend/src/mexerica/berga/routes.mongo.test.ts
  - id: openwiki-source-adb038859565fbb78a246d4c
    resource: repo://apps/backend/src/mexerica/berga/routes.ts
  - id: openwiki-source-4071569e1bc1b8fabc8b2c1e
    resource: repo://apps/backend/src/mexerica/berga/routing-catalog.mongo.test.ts
  - id: openwiki-source-311f4eee15f663a3a5e3cd7e
    resource: repo://apps/backend/src/mexerica/berga/routing-catalog.ts
  - id: openwiki-source-5c4e8d71471a2e1766ced4f2
    resource: repo://apps/backend/src/mexerica/berga/run-crash.mongo.test.ts
  - id: openwiki-source-d4774dcc389714e31b56947f
    resource: repo://apps/backend/src/mexerica/berga/tools.test.ts
  - id: openwiki-source-09a724b345604678783c7503
    resource: repo://apps/backend/src/mexerica/berga/tools.ts
  - id: openwiki-source-e44f342fcf8b3d66f74d3075
    resource: repo://apps/backend/src/mexerica/chrome-extension/chrome-extension-awareness.test.ts
  - id: openwiki-source-e8928fa660596691f86f1ec4
    resource: repo://apps/backend/src/mexerica/chrome-extension/chrome-extension.test.ts
  - id: openwiki-source-11a8bea539ff221f0ce78146
    resource: repo://apps/backend/src/mexerica/chrome-extension/hub.ts
  - id: openwiki-source-2a4f0f6c66e18bbd9e8a8d71
    resource: repo://apps/backend/src/mexerica/drive/access.ts
  - id: openwiki-source-59d66e6315250f88e44a91b6
    resource: repo://apps/backend/src/mexerica/gestao/app.ts
  - id: openwiki-source-4fc308dec394fbb8df70d7fd
    resource: repo://apps/backend/src/mexerica/gestao/audit-read.ts
  - id: openwiki-source-ca501b7073d20977249deb66
    resource: repo://apps/backend/src/mexerica/gestao/sessions.ts
  - id: openwiki-source-674992775aefa324982fd8ae
    resource: repo://apps/backend/src/mexerica/gestao/usage.ts
  - id: openwiki-source-8efa56156771aebfa1028e31
    resource: repo://apps/backend/src/mexerica/lean-tools.test.ts
  - id: openwiki-source-2593994bf77610b0cc9ca478
    resource: repo://apps/backend/src/mexerica/lean-tools.ts
  - id: openwiki-source-c6142ebdf5f69558911c2163
    resource: repo://apps/backend/src/mexerica/personal-notes/routes.mongo.test.ts
  - id: openwiki-source-0c4a9cf15c9de4b74993362f
    resource: repo://apps/backend/src/mexerica/personal-people/routes.mongo.test.ts
  - id: openwiki-source-0ad8d5c7b9beeba664fd271e
    resource: repo://apps/backend/src/mexerica/personal-tasks/erasure.mongo.test.ts
  - id: openwiki-source-17da768f7063110362496baf
    resource: repo://apps/backend/src/mexerica/personal-tasks/routes.mongo.test.ts
  - id: openwiki-source-fe224bd98b8625590a4a7d75
    resource: repo://apps/backend/src/mexerica/private-rooms/routes.ts
  - id: openwiki-source-e611fc339047de6dd2e5d73e
    resource: repo://apps/backend/src/mexerica/shared-tasks/access.ts
  - id: openwiki-source-e9ad92bfce813c64664afdf0
    resource: repo://apps/backend/src/mexerica/shared-tasks/collection.ts
  - id: openwiki-source-26c0a67563705874a532e64f
    resource: repo://apps/backend/src/mexerica/shared-tasks/departure.ts
  - id: openwiki-source-316456ce2670dc84e07e82e3
    resource: repo://apps/backend/src/mexerica/shared-tasks/erasure.ts
  - id: openwiki-source-ae5f8f9fc1d98be717d23e47
    resource: repo://apps/backend/src/mexerica/shared-tasks/reads.ts
  - id: openwiki-source-f1fedb2db128dbfbdec20d1e
    resource: repo://apps/backend/src/mexerica/shared-tasks/routes.ts
  - id: openwiki-source-17b0a6d2ffc8de38383769d3
    resource: repo://apps/backend/src/mexerica/shared-tasks/shared-tasks.mongo.test.ts
  - id: openwiki-source-9c1210536418c14e1e757172
    resource: repo://apps/backend/src/mexerica/shared-tasks/store.ts
  - id: openwiki-source-1fabf20bef40206a2eae6db0
    resource: repo://apps/backend/src/mexerica/support-tickets/issue.ts
  - id: openwiki-source-00ddf50536ae402e49db901a
    resource: repo://apps/backend/src/mexerica/support-tickets/mask.ts
  - id: openwiki-source-b49e4abe6ceca41808cd622e
    resource: repo://apps/backend/src/mexerica/support-tickets/routes.ts
  - id: openwiki-source-0d796455088d9502c92133a5
    resource: repo://apps/backend/src/mexerica/team-data/registry.ts
  - id: openwiki-source-77a5ec7690fe81e2f57031da
    resource: repo://apps/backend/src/otel/metrics.ts
  - id: openwiki-source-6029c2798a2e2ad2dbb14f74
    resource: repo://apps/backend/src/routes/agent/chat-post-admission.ts
  - id: openwiki-source-104487670d1f73c0bce87ea8
    resource: repo://apps/backend/src/routes/agent/claim-or-enqueue.ts
  - id: openwiki-source-1fe322301741ed55626dacc9
    resource: repo://apps/backend/src/routes/agent/routes-chat-post.ts
  - id: openwiki-source-556b90781b28cbbf301e5d6a
    resource: repo://apps/backend/src/routes/agent/run-stream.ts
  - id: openwiki-source-844a005bc163ff3c58387858
    resource: repo://apps/cli/src/api.rs
  - id: openwiki-source-aad65489ec34dc1148da15ec
    resource: repo://apps/desktop/electron/agent/chat-attempt.ts
  - id: openwiki-source-cb65cab512adc293f83d9fac
    resource: repo://apps/desktop/electron/api-endpoint.ts
  - id: openwiki-source-1e2c1d54ae696a4005b981b0
    resource: repo://apps/desktop/electron/auth/passkey.ts
  - id: openwiki-source-c3e96f7a7331121e1b2a2d9b
    resource: repo://apps/desktop/src/lib/teamOverviewNav.test.ts
  - id: openwiki-source-816248b78f771ce7a184df3b
    resource: repo://apps/desktop/src/lib/teamOverviewNav.ts
  - id: openwiki-source-f7e3ca53045358297e4136ac
    resource: repo://apps/desktop/src/mexerica/areas/visibility.test.ts
  - id: openwiki-source-ccf14677ab8c071cd6003630
    resource: repo://apps/desktop/src/mexerica/areas/visibility.ts
  - id: openwiki-source-e5d71bc94f9bd1b7e8522396
    resource: repo://apps/desktop/src/mexerica/availability.ts
  - id: openwiki-source-e08f92b301f7df985ec582f1
    resource: repo://apps/desktop/src/mexerica/berga/AutopilotAutoSection.tsx
  - id: openwiki-source-4ce4b108baed29d5b233f8e2
    resource: repo://apps/desktop/src/mexerica/berga/AutopilotPanel.tsx
  - id: openwiki-source-1eae681f151e810a4e9817b4
    resource: repo://apps/desktop/src/mexerica/berga/AutopilotProposalCard.tsx
  - id: openwiki-source-ecf99b054c63127f94d4ada1
    resource: repo://apps/desktop/src/mexerica/berga/AutopilotRulesPanel.tsx
  - id: openwiki-source-8c0e8b085faa7196700e8985
    resource: repo://apps/desktop/src/mexerica/berga/AutopilotScheduleSettings.tsx
  - id: openwiki-source-e02d393e8b5c239ef7e5bc5c
    resource: repo://apps/desktop/src/mexerica/berga/name.ts
  - id: openwiki-source-a8bd2bf9ec943f3f69a6d905
    resource: repo://apps/desktop/src/mexerica/berga/RequestActions.tsx
  - id: openwiki-source-a3643c9835646026eb0a5199
    resource: repo://apps/desktop/src/mexerica/berga/TowerView.test.tsx
  - id: openwiki-source-d34a90247970166f6f310dc7
    resource: repo://apps/desktop/src/mexerica/personal-areas/categories.test.ts
  - id: openwiki-source-abae848891ee986e47bc0cea
    resource: repo://apps/desktop/src/mexerica/personal-notes/NoteEditor.tsx
  - id: openwiki-source-b9045c09cde6c9748f312fea
    resource: repo://apps/desktop/src/mexerica/personal-notes/NotesContent.tsx
  - id: openwiki-source-7a1b5b9b412cee2487bcb7c7
    resource: repo://apps/desktop/src/mexerica/personal-notes/PersonalNotesPage.safety.test.tsx
  - id: openwiki-source-5aeea3147c73fd248efd19b0
    resource: repo://apps/desktop/src/mexerica/personal-notes/PersonalNotesPage.test.tsx
  - id: openwiki-source-fe3ac28127a0b6fbbb88cd84
    resource: repo://apps/desktop/src/mexerica/personal-people/PeopleContent.tsx
  - id: openwiki-source-3cc2f1ec5442c0335caa7b7c
    resource: repo://apps/desktop/src/mexerica/personal-people/PersonalPeoplePage.safety.test.tsx
  - id: openwiki-source-30c8d181165d1d7eb2019c40
    resource: repo://apps/desktop/src/mexerica/personal-people/PersonalPeoplePage.test.tsx
  - id: openwiki-source-db84a854af2ec0273a4b7a3d
    resource: repo://apps/desktop/src/mexerica/personal-tasks/groups.test.ts
  - id: openwiki-source-572b77200871efb9fc78fe6d
    resource: repo://apps/desktop/src/mexerica/personal-tasks/PersonalTasksPage.test.tsx
  - id: openwiki-source-05a59af18dc5914cf33cf871
    resource: repo://apps/desktop/src/mexerica/shared-tasks/board.ts
  - id: openwiki-source-bd4373cdd99f2ef1285853ff
    resource: repo://apps/desktop/src/mexerica/shared-tasks/SharedTasksPage.test.tsx
  - id: openwiki-source-0fb5cee436552a679ca452ac
    resource: repo://apps/desktop/src/mexerica/shared-tasks/SharedTasksPage.tsx
  - id: openwiki-source-5f8301d66b463f7135d4627a
    resource: repo://apps/desktop/src/mexerica/shared-tasks/TaskEditor.tsx
  - id: openwiki-source-b0fa202283f1abbd68123485
    resource: repo://apps/desktop/src/mexerica/shared-tasks/useSharedTasks.ts
  - id: openwiki-source-a754b1fdfe58314365543c76
    resource: repo://apps/desktop/src/views/members/memberColumns.tsx
  - id: openwiki-source-a38ebf8915ca895c06489101
    resource: repo://apps/desktop/src/views/settings/AddAgentChoice.tsx
  - id: openwiki-source-d333aedc67e10982de271e9f
    resource: repo://apps/extension/README.md
  - id: openwiki-source-f804fdeac2eaa1b7dd56afe6
    resource: repo://apps/extension/src/content/x-mentions-content.ts
  - id: openwiki-source-43be30e9c8082e9c93aec3bd
    resource: repo://apps/extension/src/panel.ts
  - id: openwiki-source-8b65be4214179fb6dc35151b
    resource: repo://apps/extension/src/shared/x-mentions.ts
  - id: openwiki-source-6e32808a125d03889786e533
    resource: repo://apps/extension/test/berga-and-regressions.test.ts
  - id: openwiki-source-84516e859349142c7f3a6bad
    resource: repo://apps/runtime/README.md
  - id: openwiki-source-e0b7c93db4c6cce84aa6f856
    resource: repo://deploy/mexerica/producao.md
  - id: openwiki-source-ab73246066bbd4ccb1990a80
    resource: repo://docs/mexerica/berga.md
generated: { by: "openwiki", at: "2026-12-15T15:31:48.188Z" }
---

# System overview

Mexerica runs coding agents (Claude Code, Codex and other ACP-speaking agents)
for teams. People talk to an agent in a shared conversation from Desktop, iOS,
Android, the CLI or a chat platform; the backend owns the conversation and
streams the agent's output; a separate **runtime** process actually runs the
agent.

```mermaid
flowchart LR
  subgraph Clients
    D["Desktop (Electron)"]
    I["iOS"]
    A["Android"]
    C["CLI"]
    S["Slack, Discord or Lark"]
  end
  B["Backend (Bun and Hono)"]
  M[(MongoDB)]
  R[(Redis)]
  O[(S3-compatible storage)]
  subgraph Runtime["Runtime (container, server or local device)"]
    G["OpenAB gateway"]
    AD["ACP adapter and agent CLI"]
  end
  D -- "HTTPS and SSE" --> B
  I -- "HTTPS and SSE" --> B
  A -- "HTTPS and SSE" --> B
  C -- "HTTPS and SSE" --> B
  S -- "webhooks" --> B
  B --- M
  B --- R
  B --- O
  B -- "ACP over WebSocket" --> G
  G --> AD
  AD -- "MCP over HTTP" --> B
```

## The pieces

- **Backend** (`apps/backend`): a single Hono app assembled in
  `apps/backend/src/index-app.ts`. It mounts route groups for auth, teams, agent
  conversations (`/agent`), triggers and reminders, MCP (`/mcp`) and its OAuth
  server (`/oauth`), per-provider integration apps (`/github-app`, `/slack-app`,
  …), chat platforms (`/slack`, `/discord`, `/lark`), the vault and admin. See
  [Backend bootstrap](../backend/server-bootstrap-and-config.md).
- **Runtime** (`apps/runtime`): a long-lived process with one coding agent
  behind the [OpenAB gateway](../runtime/openab-gateway.md). The backend does
  not run the agent; it opens an ACP session against a runtime. Runtimes can be
  managed containers, self-hosted servers, or a person's own computer through
  the [Desktop local runtime](../desktop/local-runtime.md). See
  [Runtime image](../runtime/runtime-image.md) and
  [Devices and runtimes](../backend/devices-and-runtimes.md).
- **Desktop** (`apps/desktop`): the main workspace — chat plus infrastructure
  panes and a built-in browser. Its Electron main process holds the signed-in
  account and talks to the backend; see
  [Electron architecture](../desktop/electron-architecture.md) and
  [endpoint selection](../desktop/api-endpoint-and-sign-in.md). In this build,
  adding your own computer from Settings is
  [switched off](../desktop/api-endpoint-and-sign-in.md#switched-off-in-this-build).
  [Passkeys](../desktop/api-endpoint-and-sign-in.md#passkeys) use the system
  browser.
- **iOS / Android** (`apps/ios`, `apps/android`): mobile clients that pick a
  conversation back up away from the desk. See [iOS](../clients/ios.md) and
  [Android](../clients/android.md).
- **CLI** (`apps/cli`): Rust client for conversations, bots, triggers and the
  vault, and a way to run a local runtime as a service. See
  [CLI](../clients/cli.md).

All clients reach the same conversation endpoint, `POST /agent/chat` (Desktop in
`apps/desktop/electron/agent/chat-attempt.ts`, Android in `AgentChatApi.kt`, iOS
in `Services/Chat/AgentChatAPI.swift`, the CLI in `apps/cli/src/api.rs`).

### Chrome side panel

`apps/extension` is a standalone Manifest V3 client. Sign in directly to the
hosted or self-hosted server, select a workspace and choose a Bot or
conversation. The panel prefers Berga when available. It streams replies,
accepts file attachments and can record voice for transcription. **Use this
page** attaches the title, URL, selection and readable text, not form values.
Annotation mode can attach a screenshot with up to ten pins.

Mentions on X in the extension use the Mexerica bot handle.

The backend bridge in `apps/backend/src/mexerica/chrome-extension/` reports
connected panels and their conversation match. A specified panel must exist; the
server does not silently substitute another. Disconnecting or replacing the
event stream cancels outstanding requests. Browser content is treated as
external data. The panel and its background tabs are distinct from
[Desktop profile pairing](../desktop/local-runtime.md#chrome-profile).

## Which backend a client talks to

Every client starts on the same built-in backend, `https://api.mexerica.app`,
and can be pointed at another one. Desktop resolves its endpoint in
`apps/desktop/electron/api-endpoint.ts`: a launch-time `MEXERICA_API_URL` (or
the legacy `NUPHOS_API_URL`, which `bun run dev` sets) wins, then the endpoint
saved from the sign-in screen, then the built-in default. Details are in
[Desktop backend endpoint selection and sign-in](../desktop/api-endpoint-and-sign-in.md).

## One agent turn, end to end

```mermaid
sequenceDiagram
  participant Client
  participant Route as POST /agent/chat
  participant Queue as Run admission / pending queue
  participant Turn as Preview turn runner
  participant GW as OpenAB (runtime)
  participant Agent as ACP adapter + agent
  Client->>Route: message, conversation id, streamId
  Route->>Route: resolve team, conversation, credential access
  Route->>Route: resolve runtime for conversation
  Route->>Queue: claim session or enqueue
  alt session busy
    Queue-->>Client: {status: queued}
  else claimed
    Route->>Turn: launchAcceptedChatTurn (background)
    Route-->>Client: SSE stream of run frames
    Turn->>GW: WebSocket (acp.v1, bearer) + session/new or load
    Turn->>GW: session/prompt
    GW->>Agent: prompt
    Agent-->>GW: session/update (text, tools, permission requests)
    GW-->>Turn: updates
    Turn-->>Client: frames (text, tool cards, decisions)
  end
```

1. **Accept.** `apps/backend/src/routes/agent/routes-chat-post.ts` validates the
   body, resolves the verified team, the stored conversation (if any) and any
   requested credential access, and reuses an existing in-memory run for the
   same `streamId` so a reconnecting client re-attaches instead of starting a
   new turn.
2. **Pick a runtime.** `resolveConversationChatRuntime` chooses the runtime for
   the conversation. If the agent still needs someone to sign it in, or its
   computer is offline, the message is queued instead of run.
3. **Admit.** A new message must hold the per-session claim. When the session is
   already running, `claimAgentRunOrEnqueue`
   (`routes/agent/claim-or-enqueue.ts`) parks the message in the pending queue
   for the live turn; transcript messages never overtake ones already queued,
   and a message that raced the end of the previous turn is recovered and run.
   See [Conversations and turns](../backend/conversations-and-turns.md).
4. **Run.** The route creates an in-memory agent run, starts the turn in the
   background (`launchAcceptedChatTurn` in `chat-post-run.ts`) and immediately
   returns `streamAgentRunResponse`, a server-sent-event stream that replays
   frames from `resumeFrom` and then follows new ones with heartbeats.
5. **Talk ACP.** `runClaudeCodePreviewChatTurn`
   (`routes/agent/chat-preview-turn.ts`) prepares the prompt, memory, MCP
   servers and credentials, then drives an `OpenAbAcpClient`. The client
   connects a WebSocket to the runtime with subprotocols `openab.bearer.<key>`
   and `acp.v1`; a local device's runtime is reached through its tunnel instead
   of a direct socket. See
   [ACP bridge to agent runtimes](../backend/acp-runtime-bridge.md).
6. **Stream back.** ACP `session/update` messages become run frames (text,
   reasoning, tool cards). Permission requests become approval cards that any
   participant can answer; the decision flows back to the runtime.
7. **Agent tools.** The agent reaches Mexerica features (files, resources,
   credentials, webhooks, memory) through the backend's MCP endpoint, bridged
   into the runtime over HTTP. See [MCP endpoints](../backend/mcp-server.md).

Timeouts in `openab-acp-connect.ts` bound each stage: 15 s to connect, 30 s per
call, a 3-minute idle window re-armed by any update, a 32-minute progress window
(just above OpenAB's own 30-minute hard timeout plus grace) and a 15-minute
window for the first model output.

## Persistence and shared state

MongoDB holds accounts, teams, conversations, messages and integration bindings;
Redis coordinates runs and queues across backend instances; S3-compatible
storage holds files and attachments. See
[Data model and persistence](../backend/data-model-and-persistence.md).

## Where to go next

- Running everything locally:
  [Local development stack](../operations/local-development.md).
- Deploying your own:
  [Self-hosting and deployment](../operations/self-hosting-deployment.md).
- Repository conventions and CI:
  [Repository layout and tooling](repository-layout-and-tooling.md).
- Product features, one page each:
  [Cloud computers](../features/cloud-computers.md),
  [Engine](../features/engine.md), [Pages](../features/pages.md),
  [Projects](../features/projects.md), [Skyberga](../features/skyberga.md) and
  [Web client](../features/web-client.md).

## Product modules and data ownership

The workspace includes
[project notebooks](../backend/memory-and-skills.md#projects-and-project-memory),
Drive items and comments, private rooms, and Berga's briefs and autonomy
controls. The backend owns visibility and persistence. When adding team or
account data, check the export and deletion registry as well as normal request
handlers. The management area has separate access checks, session and usage
views, and an audit trail for reads. Do not infer management access from
ordinary team membership.

### Personal areas

Desktop checks availability before showing **My tasks**, **People** and
**Notes**. Each area is private to one person in one team. Team membership or
administrator status does not grant access to another person's records. These
are online views, not a local offline queue.

- **My tasks** saves a quick entry to **Inbox** with just its title. A date is
  set only when the typed text names one, even when the entry is added from
  **Today**. Details support dated repeats. Archiving is separate from
  completing or deleting a task.
- **People** keeps personal contacts, important dates and routines.
- **Notes** supports quick capture and search. A failed save keeps the draft,
  and a conflict presents both versions.

Notes appear as a wall of cards, and People and Notes are added and edited in a
modal. They show category filters with counts. Notes can have a colour, be
pinned or archived, and a person can carry contact details. The server can show
a notice in these areas. Built-in categories use stable keys; custom categories
use the names you enter. Before saving, a window without a recent availability
check asks the server again. If access is denied, it does not send the edit.

The server enables each area by default. An optional pilot list narrows access
for that area. Account and team erasure remove the corresponding records.
Personal tasks are separate from the two-person assignments below.

Each person can turn **My tasks**, **People**, **Notes** and the calendar off.
The choice is stored on the server for that person; the device is used only as a
fallback. Turning an area off hides it on this device without deleting its
records, and the switch is not visible to other members.

### Human shared tasks

Desktop has a separate team view for work one person assigns to one other
eligible member of the same team. The backend requires a human session, binds
access to the participant’s current membership, and does not grant visibility to
other members or administrators. Shared tasks do not become Bot tasks or
calendar items. The read and write settings both default off; write also
requires read. Team exports omit these records; team or account erasure removes
the task and its embedded history and operation receipts.

An explicit team-member setting, off by default, lets active administrators and
editors assign work to another eligible member of their own team without a
configured pair. It does not give anyone access to tasks they did not send or
receive. Each participant's task list remains bounded. Legacy deployments can
still configure one distinct pair per team. Providing a nonempty pair setting
prevents team-member mode; invalid pair entries leave that mode unavailable and
grant no pair access. The sidebar discovers availability on mount, scope change,
focus or reconnection; periodic refresh is limited to the open, authorized page.
Writes confirm the human session before starting and fence the session record in
the task transaction; the response checks the session again.

Task writes check both participants' account deletion deadlines, regardless of
whether the login or membership still exists. The check uses the MongoDB clock,
not the application server clock. The transaction checks again before commit,
and account erasure uses the same account fence to serialize with in-flight
writes. From either participant's deletion deadline, neither can read a task or
obtain its history, even before account erasure. Closed tasks stop appearing
after 90 days and the periodic erasure job removes their entire records,
including history and receipts. Open tasks do not expire. The recipient
selector, task lists and details distinguish people with identical display names
by using usernames already available in the team. Labels omit emails and
internal IDs. Ambiguous recipients are not offered; for an existing task, an
unavailable label stays generic without changing who can read the task. New
closures use a MongoDB timestamp; older closed rows fall back to their last
update time. The Desktop leaves no item-specific notice after a refresh removes
a task.

The shared-task HTTP failure count has only two outcome labels, conflict and
error, and carries no task content or identifiers. The assignment form uses the
desktop's labeled, keyboard- operable person selector.

### Problem reports from a chat

A person can report a problem from a chat. The offer appears only on the
official server. Before the person sees the report card, the server masks
secrets and obvious personal data such as e-mail addresses, phone numbers, tax
ids, card numbers and credentials in links. The report can go to an external
tracker that the operator configures. Support reports are enabled by default.

A screenshot attached to a report is kept only until the report is sent. The
person can add a follow-up to a report they sent.

### Berga full access for Bots

A server key, `MEXERICA_BERGA_FULL_ACCESS`, controls whether a Bot can use Berga
with full access. Routes for Bots accept the owner's own Berga, and the Tower
can report who asked for a task and which project and pull requests it links to.
Connections are set only by an explicit mark, never by a schedule.

On Claude Code, Berga's coordination tools can be declared up front while
`MEXERICA_BERGA_ALWAYS_LOADED` is on, so they are available without a separate
lookup.

### Berga Director mode

On the server, Berga can run in Director mode, which plans and reviews work for
a team's Bots. Each approved step makes a single model call and checks access
when the data is read. A paid but unusable gateway response does not start
another engine in Director mode. The Director routes are declared in the access
table, so they are not reachable without it. Desktop has a Director window and a
Director summary card, which show the Director's record of work and let the
person review it.

### Berga identity

The chat title and sender display **Berga**. At startup the backend uses the
identity index to rename only Berga chats with the former all-caps title.
Unrelated chats with the same title are left alone.

### Berga queues and interrupted work

`berga_overview` reads the person's Bot queues for the current team in one
query. It counts waiting, running and needs-attention steps, including zero
counts for idle Bots. An unexpected run failure marks the step failed rather
than leaving it in progress. The request stays open for recovery until its
deadline. Restarting the Task puts the step back in progress. Cancellation,
pause and stop are not crashes.

On a new or lost runtime session, Berga selects the original conversation’s
active and paused requests before applying its limit. The recovery prompt
retains complete request references, distinguishes a failed lookup from no
pending requests, and does not grant permission to resume paused work. In a
private owner turn, `berga_overview` puts those requests ahead of the usual
recent history and uses the state returned by the later read; the Tower’s
general list is unchanged.

### Pausing Berga dispatch

For a ready Bot the person owns, the Tower can offer a meeting shortcut when a
team or managed meeting account is available. Selecting it opens the
specialist's chat. It does not delegate work or start a meeting. See
[meeting availability](../backend/acp-runtime-bridge.md#meeting-participation).

Desktop shows **Pause next steps** and **Resume request** in the Tower only for
a signed-in owner on a server advertising `requestPause: 1`. The server route
option defaults to off. Older deployments omit the controls. Resuming requires
confirmation; if the Tower is full, the request remains paused. Cancellation is
separate and final.

The backend can pause the next steps of a running request. A step reserved
before the pause may finish; the request reports `pausing` until outstanding
work settles, then `paused`. Stopping takes precedence. Resuming requires the
current pause revision and valid access to the original conversation. Concurrent
resumes advance the request only once, preserving the time left at the pause.
This is separate from scheduling stalled-task checks.

Once no step is starting, running or waiting, a paused request can release its
active slot. Up to five requests can be parked per person and team; when that
space is full, the paused request retains its slot. A parked request never
resumes automatically. Explicit resume competes with new requests for active
capacity and returns `no_slot` if none is available.

Before enabling pause, verify compatibility across API replicas, queue consumers
and recovery workers, including the unique parking index. Before rollback, set
`requestPause` to `resume-only` on all API replicas. This maintenance mode still
advertises version 1 but exposes controls only for paused or pausing requests.
New pauses return 404 even from an outdated screen. Owners can resume
explicitly; changing modes never resumes work. Wait for pending writes and
verify that no paused requests remain immediately before the switch. Do not
force a resume or cancellation to clear the queue. See the
[deployment guide](../../deploy/mexerica/producao.md).

### Berga stalled tasks

When the server advertises `autopilot: 1`, Desktop offers a manual check in the
Tower. It considers the owner's private tasks idle for more than three minutes
with no active run, queued work or open question. Shared, delegated and Full
Access tasks are excluded. The tool-free classifier rechecks privacy and live
state around diagnosis. It proposes a reply or flags a decision; the person can
open the task or dismiss the proposal. A manual check alone does not send a
message.

With `autopilotAssisted: 1` as well, the person can edit a suggested reply and
send it from the Tower. Decision-only proposals do not offer this action. The
server reserves the session exclusively and rechecks the final history and task
eligibility. It refuses busy, changed or unverifiable tasks instead of queuing a
reply. A stable message ID lets the server reconcile a timeout without
duplicating delivery. The message is attributed to **Berga Autopilot** without
extra permissions, and the server records the outcome in its audit log.

With `autopilotSchedule: 1`, **Stalled tasks → Schedule** offers automatic
checks every 15, 30, 60 or 120 minutes. Each person opts in separately for each
team. Focus mode, quiet hours and the daily limit follow the person's settings.
By default, scheduled checks only create proposals in the Tower. The schedule
explains that each check sends the text of up to three stalled private tasks to
the AI and counts against the person's or team's AI usage. With active rules, a
suggested reply requires a second request using the same task text and account.

With `autopilotAuto: 1`, enabling scheduled checks also makes a separate consent
option available for limited automatic replies. Only new, high-confidence
proposals after consent can qualify: a simple continuation or a retry after a
temporary failure. The server sends a fixed localized template, never generated
reply text. Decisions and ineligible tasks stay for human review.

Before sending automatically, the server also checks the question being answered
and the full history since the owner's last message, including that message. An
earlier automated reply does not reset this window. If the history is incomplete
or exceeds 200 messages, Berga does not reply automatically. A risky question,
an attachment or external content also prevents automatic delivery. Examples
include network downloads, dependency installs, sub-agent work and output from
an unverified background process. Refusals are recorded in Activity. This check
does not replace the person's decision in assisted mode. The
[deployment recipe](../operations/self-hosting-deployment.md#mexerica-deployment-settings)
enables automatic replies by default; `MEXERICA_BERGA_AUTOPILOT_AUTO=false`
turns them off.

Each send requires a short-lived, single-use authorization and respects the task
cooldown and daily reply limit. Activity records the automated sender; its reply
is not a new human turn. Turning off scheduled checks revokes automatic replies.
See [Berga](../../docs/mexerica/berga.md).

After three consecutive automated nudges for the same reason and the same last
human message, Berga leaves the task for the owner instead of sending another
nudge. A different reason or a new human message breaks the streak.

When `autopilotRules: 1` is advertised, **Stalled tasks → Rules** lets the
person review
[suggestions from private tasks](../backend/memory-and-skills.md#berga-operational-rules).
Berga first classifies without rules. Only a `nudge` can enter the second pass.
Rules can narrow eligibility, never raise confidence, turn a decision into a
continuation or make an unsafe draft eligible for automatic delivery.
