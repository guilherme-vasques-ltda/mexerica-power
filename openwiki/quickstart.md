---
type: guide
title: Quickstart
description: Orientation to the Mexerica monorepo and a task-to-page routing map for the wiki — where to read about the backend, agent turns and runtimes, Desktop, mobile apps, CLI, local development, self-hosting, releases and tests.
tags: [quickstart, overview, navigation]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T05:30:42.861Z
sources:
  - id: openwiki-source-18ea51f591fdac987766ed92
    resource: repo://apps/backend/src/config/mexerica-personal-areas.test.ts
  - id: openwiki-source-db840d7b617c81380413682c
    resource: repo://apps/backend/src/mexerica/computer-wait/store.ts
  - id: openwiki-source-56a7bc552b4733125090a028
    resource: repo://apps/backend/src/mexerica/plugins/overview.mongo.test.ts
  - id: openwiki-source-d5c45bc60dd8407bf05f6212
    resource: repo://apps/backend/src/mexerica/plugins/README.md
  - id: openwiki-source-291d23556f8f34b941c08cb8
    resource: repo://apps/backend/src/mexerica/projects/schema.ts
  - id: openwiki-source-f1fedb2db128dbfbdec20d1e
    resource: repo://apps/backend/src/mexerica/shared-tasks/routes.ts
  - id: openwiki-source-6247a1b211847fd05e4d3b64
    resource: repo://apps/backend/src/mexerica/shared-tasks/rules.test.ts
  - id: openwiki-source-1c83b8be0cca6c2bcdbfd32f
    resource: repo://apps/backend/src/mexerica/vault-secret-card.ts
  - id: openwiki-source-43cf441ea9f589da72bc88b5
    resource: repo://apps/backend/src/mexerica/visual-work.ts
  - id: openwiki-source-b5dfc47688ca693992bb8349
    resource: repo://apps/desktop/chrome-extension/README.md
  - id: openwiki-source-8a5dfc06a14bbd0d90a78922
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/README.md
  - id: openwiki-source-8f3bd26e4b0a59d66b22bf3e
    resource: repo://apps/desktop/src/mexerica/computer-wait/contract.ts
  - id: openwiki-source-7823bdf9a19b658ecd583028
    resource: repo://apps/desktop/src/mexerica/home/BotSessionGroups.tsx
  - id: openwiki-source-8e9d383c7d0e6cd3f0a8d1b8
    resource: repo://apps/desktop/src/mexerica/plugins/PluginsPage.tsx
  - id: openwiki-source-6045635ee2a0db2f265eb9cd
    resource: repo://apps/desktop/src/mexerica/projects-area/ProjectsPage.tsx
  - id: openwiki-source-d333aedc67e10982de271e9f
    resource: repo://apps/extension/README.md
  - id: openwiki-source-67805057d6901175c74f9b78
    resource: repo://docs/mexerica/engine-desktop.md
  - id: openwiki-source-c1f096ce20d76084096af459
    resource: repo://docs/mexerica/engine-vps.md
  - id: openwiki-source-f6bdc63133f5484c3eb22ed9
    resource: repo://packages/skyberga/README.md
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-c781c6131274697ff120e65d
    resource: repo://scripts/dev.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Quickstart

Mexerica runs coding agents (Claude Code, Codex and other ACP agents) for teams.
People and Bots share conversations from Desktop, iOS, Android, the CLI or chat
platforms; a **Bun/Hono backend** owns conversations and streams turns; a
separate **runtime** (OpenAB gateway + agent CLI) runs each agent, in a managed
container, on a server, or on someone's own computer.

```text
apps/backend   Bun + Hono API          apps/desktop  Electron + React workspace
apps/runtime   runtime image + OpenAB  apps/cli      Rust terminal client
apps/ios       SwiftUI client          apps/android  Jetpack Compose client
deploy/        compose, mexerica, helm, railway  scripts/  dev launcher, e2e, CI checks
```

Start with [System overview](architecture/system-overview.md) for how the pieces
fit and how one turn travels from a client to a runtime and back.

## Find the right page

| I want to…                                                               | Read                                                                                         |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| understand the architecture end to end                                   | [System overview](architecture/system-overview.md)                                           |
| know the repo layout, toolchains, lint and CI rules                      | [Repository layout and tooling](architecture/repository-layout-and-tooling.md)               |
| run everything locally (`bun run dev`)                                   | [Local development stack](operations/local-development.md)                                   |
| change backend startup, middleware or env vars                           | [Backend bootstrap, configuration and observability](backend/server-bootstrap-and-config.md) |
| work on sign-in, tokens, MFA, teams and roles                            | [Authentication, identity and teams](backend/auth-and-identity.md)                           |
| find where data lives (Mongo, Redis, S3, secrets, vault)                 | [Data model and persistence](backend/data-model-and-persistence.md)                          |
| change how a message becomes a turn, queues or streams                   | [Conversations, messages and turns](backend/conversations-and-turns.md)                      |
| change how the backend talks ACP to runtimes, permissions, runtime moves | [ACP bridge to agent runtimes](backend/acp-runtime-bridge.md)                                |
| work on devices, Boxes, the reverse tunnel, runtime catalog              | [Devices, Boxes and runtime catalog](backend/devices-and-runtimes.md)                        |
| work on cron/webhook Triggers or reminders                               | [Triggers, reminders and webhooks](backend/triggers-and-reminders.md)                        |
| work on memory, skills or standing instructions                          | [Memory, skills and instructions](backend/memory-and-skills.md)                              |
| work on Bots, channels, mentions                                         | [Bots and channels](backend/bots.md)                                                         |
| work on connected cloud/SaaS accounts and credentials                    | [Connected accounts, connectors and credentials](backend/integrations-and-credentials.md)    |
| work on Slack, Discord or Lark                                           | [Slack, Discord, Lark and WhatsApp integrations](backend/chat-platform-integrations.md)      |
| work on `/mcp`, team MCP servers or the MCP proxy                        | [Backend MCP endpoints and team MCP servers](backend/mcp-server.md)                          |
| understand Desktop's processes, preload and IPC                          | [Desktop Electron architecture](desktop/electron-architecture.md)                            |
| see how Desktop picks its server (`api-endpoint.ts`) and signs in        | [Desktop backend endpoint selection and sign-in](desktop/api-endpoint-and-sign-in.md)        |
| work on the chat UI, composer, split panes, renderer conventions         | [Desktop agent chat and workspace UI](desktop/agent-chat-ui.md)                              |
| work on Kubernetes, Grafana, dashboards, cloud panes, browser            | [Desktop infrastructure and integration panes](desktop/infrastructure-panes.md)              |
| work on the local runtime, local exec/browser/Computer Use               | [Desktop local runtime](desktop/local-runtime.md)                                            |
| change the runtime container, adapters, login programs                   | [Runtime container image and agent adapters](runtime/runtime-image.md)                       |
| change the Rust ACP gateway, console, jobs                               | [OpenAB gateway](runtime/openab-gateway.md)                                                  |
| work on the iOS app                                                      | [iOS app](clients/ios.md)                                                                    |
| work on the Android app                                                  | [Android app](clients/android.md)                                                            |
| work on the `mexerica` CLI or `mexerica agent`                           | [Mexerica CLI](clients/cli.md)                                                               |
| deploy your own (Compose, Helm, Railway)                                 | [Self-hosting and deployment](operations/self-hosting-deployment.md)                         |
| cut a release or understand tags and provenance                          | [Releases and distribution](operations/releases.md)                                          |
| write or run tests, including `bun run e2e`                              | [Testing strategy](testing/testing-strategy.md)                                              |

## Ground rules worth knowing first

For refreshes and evidence checks see
[Maintaining the code wiki](../docs/mexerica/openwiki.md).

- Develop with `bun run dev` from the repository root; never start Desktop on
  its own. Every checkout gets isolated ports, profile and sign-in.
- Backend env vars are read only in `apps/backend/src/config/`, and
  `.env.example` changes in the same PR.
- A change that alters an API contract used by both backend and Desktop lands in
  one PR.
- Commits need a DCO sign-off; PR titles follow Semantic Commit Messages.
- The source code and tests are authoritative; this wiki summarises them and
  cites the files behind each statement.

## Mexerica feature map

Each product feature has its own page in [features](features/index.md):
[Bot setup](features/bot-setup.md),
[Cloud computers](features/cloud-computers.md), [Engine](features/engine.md),
[Inbox and questions](features/inbox-and-questions.md),
[Pages](features/pages.md), [Project issues](features/project-issues.md),
[Projects](features/projects.md),
[Routines and connected work](features/routines-and-connected-work.md),
[Skyberga](features/skyberga.md), [Web client](features/web-client.md) and
[Work and delegation](features/work-and-delegation.md).

Compare
[private tasks, people and notes](architecture/system-overview.md#personal-areas)
with
[tasks shared by two people](architecture/system-overview.md#human-shared-tasks).

For a computer that is offline, compare
[Desktop's wait offer](desktop/agent-chat-ui.md#waiting-for-a-computer) with
[server queue ordering and recovery](backend/conversations-and-turns.md#waiting-for-an-offline-computer).

For the standalone
[Chrome side panel](architecture/system-overview.md#chrome-side-panel), see
[extension build and tests](testing/testing-strategy.md#chrome-extension). The
[Desktop Chrome profile](desktop/local-runtime.md#chrome-profile) is a separate
integration.

For Mac guidance, approvals, Point and Ask or live assistance, start at
[Skyberga on macOS](desktop/local-runtime.md#skyberga-on-macos). For meeting
participation and usage records, see
[meeting Bots](backend/acp-runtime-bridge.md#meeting-participation).

Use [Maps and Screens](desktop/agent-chat-ui.md#maps-and-screens) to describe a
process or try a simulated journey directly from chat.

For the [embedded engine](desktop/local-runtime.md#embedded-engine) included by
default on Desktop, see [per-Bot selection](backend/bots.md#choosing-an-engine),
[private Linux hosting](clients/cli.md#private-linux-engine-host) and
[image analysis](desktop/electron-architecture.md#image-analysis).

For organizing tasks and linked Capy conversations in Projects, see
[Personal project groups](backend/memory-and-skills.md#personal-project-groups).

For approved coding tasks in private Bot chats, see
[Development plugins](backend/integrations-and-credentials.md#development-plugins).
For read-only progress across a connected project, see
[Project progress in Capy](backend/integrations-and-credentials.md#project-progress-in-capy).

Start with
[Projects and memory](backend/memory-and-skills.md#projects-and-project-memory),
[Sessions](backend/bots.md#sessions-and-scheduled-runs),
[live cards](desktop/agent-chat-ui.md#live-cards-in-channel-posts),
[Vault cards](backend/data-model-and-persistence.md#secret-cards-and-masking),
[WhatsApp](backend/chat-platform-integrations.md#whatsapp-on-the-bots-computer),
[Auto Mode](backend/conversations-and-turns.md#auto-mode),
[Boxes](backend/devices-and-runtimes.md#boxes) or
[server settings](operations/self-hosting-deployment.md#mexerica-deployment-settings).
Look under each app's `mexerica/` directory for product-specific behavior.
