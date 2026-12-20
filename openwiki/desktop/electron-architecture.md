---
type: architecture
title: Desktop Electron architecture
description: How Mexerica Desktop is built — Vite builds the React renderer and the Electron main and preload scripts; the main process owns accounts, network, local runtime and OS integration and exposes typed channel maps over IPC; the preload bridge exposes `window.api`; plus userData/profile isolation, single-instance deep links, auto-update and quit teardown.
tags: [desktop, electron, ipc, preload, architecture]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-15T00:20:20.354Z
sources:
  - id: openwiki-source-499968bb06e5d805c3c2a089
    resource: repo://apps/backend/src/mexerica/skyberga/tools.test.ts
  - id: openwiki-source-fd6c3250f9cfa989e9a41618
    resource: repo://apps/backend/src/routes/desktop-crash-reports.ts
  - id: openwiki-source-d9b2b46a62e94fe33010575c
    resource: repo://apps/desktop/electron/crash-reporter.test.ts
  - id: openwiki-source-05ac5031e5ccadb8bfe1541c
    resource: repo://apps/desktop/electron/crash-reporter.ts
  - id: openwiki-source-d2a9867ccc1417fd80a2b113
    resource: repo://apps/desktop/electron/local-diagnostics/port-inspector.ts
  - id: openwiki-source-94a4cbad9670972e25c54e98
    resource: repo://apps/desktop/electron/local-diagnostics/pressure.test.ts
  - id: openwiki-source-2486473471e11193dd656d8b
    resource: repo://apps/desktop/electron/local-diagnostics/process-actions.test.ts
  - id: openwiki-source-eafeed1669df7adc42f8b0ae
    resource: repo://apps/desktop/electron/local-diagnostics/process-actions.ts
  - id: openwiki-source-f507b8f94c2eb7fb0b4b19aa
    resource: repo://apps/desktop/electron/local-diagnostics/service.test.ts
  - id: openwiki-source-234b0115ee4a03e0d6dce57b
    resource: repo://apps/desktop/electron/main.ts
  - id: openwiki-source-4b70f331f2e90d5ca23cc156
    resource: repo://apps/desktop/electron/main/app-paths.ts
  - id: openwiki-source-e02271d06aac3393d411adf4
    resource: repo://apps/desktop/electron/main/auto-update.ts
  - id: openwiki-source-5489c5dd5582aaa9fda83c3b
    resource: repo://apps/desktop/electron/main/mexerica/engine/image-cards.test.ts
  - id: openwiki-source-8a5dfc06a14bbd0d90a78922
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/README.md
  - id: openwiki-source-87a84b418bf0af98a0ebf99b
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/decision-credentials.test.ts
  - id: openwiki-source-5c2f5e7a6aacdbdfadfa5b08
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/session-controller.test.ts
  - id: openwiki-source-8ac59ced2fc93e1661bde732
    resource: repo://apps/desktop/electron/main/mexerica/vision/service.test.ts
  - id: openwiki-source-f9ad4c44326314597b837ecb
    resource: repo://apps/desktop/electron/main/project-workspace-ipc.test.ts
  - id: openwiki-source-f064cc99c66ff705d2a3d9d2
    resource: repo://apps/desktop/electron/main/updater.test.ts
  - id: openwiki-source-4dc1f0e04b7ba7c1b387551b
    resource: repo://apps/desktop/electron/main/updater.ts
  - id: openwiki-source-d00558f9f0104ba9899d773c
    resource: repo://apps/desktop/electron/main/visualize-frame-guard.test.ts
  - id: openwiki-source-1dc5fc91890e9d9172245dec
    resource: repo://apps/desktop/electron/mexerica/bot-data/disposal.test.ts
  - id: openwiki-source-583bdcf3ae488f3c9b6ff0d9
    resource: repo://apps/desktop/electron/mexerica/bot-data/local.test.ts
  - id: openwiki-source-c89e71cd66e171bb8fece57d
    resource: repo://apps/desktop/electron/mexerica/bot-data/local.ts
  - id: openwiki-source-4c075fd245188de1aeedc883
    resource: repo://apps/desktop/electron/mexerica/draft-preload.ts
  - id: openwiki-source-83f837cd4d5c72d87bca21e9
    resource: repo://apps/desktop/electron/mexerica/offline-outbox-channels.ts
  - id: openwiki-source-8e6c9cd73d23d17143533c2c
    resource: repo://apps/desktop/electron/mexerica/vault-approval.ts
  - id: openwiki-source-d85c7f6978120f6b703ac193
    resource: repo://apps/desktop/electron/mexerica/vault-entries/channels.test.ts
  - id: openwiki-source-3b23e0eaaa571234b8e712cb
    resource: repo://apps/desktop/electron/mexerica/vault-entries/file-channels.test.ts
  - id: openwiki-source-361f58b35335dd828898ade4
    resource: repo://apps/desktop/electron/mexerica/vault-entries/file.ts
  - id: openwiki-source-2276cdea9e348baf2000f3e5
    resource: repo://apps/desktop/electron/mexerica/vault-entries/files.ts
  - id: openwiki-source-8c8862a71b62475a4b268c60
    resource: repo://apps/desktop/electron/mexerica/vault-restart.test.ts
  - id: openwiki-source-7f3cd95bdf93fa1a691f2e63
    resource: repo://apps/desktop/electron/mexerica/vault-totp/capture-guard.test.ts
  - id: openwiki-source-b8bcf91121f7df343cc24fdf
    resource: repo://apps/desktop/electron/mexerica/vault-totp/channels.test.ts
  - id: openwiki-source-369da6320455f184d81c23d8
    resource: repo://apps/desktop/electron/mexerica/vault-totp/platform.test.ts
  - id: openwiki-source-ca876e8aee593d57a19d8f17
    resource: repo://apps/desktop/electron/mexerica/vault-totp/store.test.ts
  - id: openwiki-source-f3af4922fd2e21c5554d49d8
    resource: repo://apps/desktop/electron/mexerica/voice-relay.test.ts
  - id: openwiki-source-4463255604fe8f01a082bdf9
    resource: repo://apps/desktop/electron/preload-parts/subframe-lock.test.ts
  - id: openwiki-source-ecfa3ecbcd2377c4bfab181b
    resource: repo://apps/desktop/electron/preload.ts
  - id: openwiki-source-1412fd6416e5d0fcbaddb243
    resource: repo://apps/desktop/electron/project-workspaces/process-manager.test.ts
  - id: openwiki-source-b9e2f874377cb9c9dc57bf3a
    resource: repo://apps/desktop/electron/project-workspaces/restart-policy.test.ts
  - id: openwiki-source-bd419873501c28f93dc23d21
    resource: repo://apps/desktop/package.json
  - id: openwiki-source-e2c679277ca2dfd665874b17
    resource: repo://apps/desktop/src/App.tsx
  - id: openwiki-source-7a3f92f5c32d058e04b54d5d
    resource: repo://apps/desktop/src/components/agent/artifacts/ArtifactFrame.test.tsx
  - id: openwiki-source-bc58d051d1d0e4c07d4ad7a5
    resource: repo://apps/desktop/src/components/agent/artifacts/artifactSandbox.test.ts
  - id: openwiki-source-042be3214e1be12495cbc1e3
    resource: repo://apps/desktop/src/mexerica/bot-data/StorageActions.tsx
  - id: openwiki-source-14e539067206a09ca35045b2
    resource: repo://apps/desktop/src/mexerica/bot-data/records.test.ts
  - id: openwiki-source-e86445afa7333f1ff556d440
    resource: repo://apps/desktop/src/mexerica/computers/LocalPressureNotice.test.tsx
  - id: openwiki-source-dadb387e6623cd7f1ae760c2
    resource: repo://apps/desktop/src/mexerica/project-workspaces/CommandOutput.test.tsx
  - id: openwiki-source-d7e6bc58ebd82a421c10709b
    resource: repo://apps/desktop/src/mexerica/skyberga/SkybergaSettings.test.tsx
  - id: openwiki-source-094f70ff99e0b4a088579376
    resource: repo://apps/desktop/src/mexerica/skyberga/SkybergaSettings.v13.test.tsx
  - id: openwiki-source-9357cb173aab298bc6da6c64
    resource: repo://apps/desktop/src/mexerica/startup-chunk.test.ts
  - id: openwiki-source-1be69a3e0436f2e6efcdd7dc
    resource: repo://apps/desktop/src/mexerica/vault-entries/VaultEntries.test.tsx
  - id: openwiki-source-60009d5ae27ad444cdb3baa7
    resource: repo://apps/desktop/src/mexerica/vault-entries/VaultEntries.tsx
  - id: openwiki-source-501a361273f5f6675a581534
    resource: repo://apps/desktop/src/mexerica/vault-restart/VaultRestart.test.tsx
  - id: openwiki-source-3350d0470a129247b686a2a8
    resource: repo://apps/desktop/src/mexerica/vaultRemoval.test.ts
  - id: openwiki-source-b8e95c100d4d13ef58f16370
    resource: repo://apps/desktop/src/mexerica/voice/live-call/GeminiBot.test.tsx
  - id: openwiki-source-6b9c49130acd8879080804e1
    resource: repo://apps/desktop/src/mexerica/voice/live-call/audio.test.ts
  - id: openwiki-source-db7e277ba9d2d01491d94af8
    resource: repo://apps/desktop/src/mexerica/voice/relay-contract.test.ts
  - id: openwiki-source-29c277c1da7df7c17292d2f6
    resource: repo://apps/desktop/test-fixtures/projects/dados.tsx
  - id: openwiki-source-5c804e0ca3cf43b5d41211a2
    resource: repo://apps/desktop/test-fixtures/projects/storage-snapshot.ts
  - id: openwiki-source-540f89b2e13706ed5c4d9ed4
    resource: repo://apps/desktop/vite.config.ts
  - id: openwiki-source-01c938e4055ddc2579bbd73c
    resource: repo://deploy/mexerica/docker-compose.override.yml
  - id: openwiki-source-be356e181b38160067d73766
    resource: repo://deploy/mexerica/env.exemplo
  - id: openwiki-source-f6bdc63133f5484c3eb22ed9
    resource: repo://packages/skyberga/README.md
  - id: openwiki-source-aab9686110f005bf052f20d4
    resource: repo://packages/skyberga/src/providers.test.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop Electron architecture

Mexerica Desktop (`apps/desktop`) is an Electron app with a React renderer, built
with Vite (`vite.config.ts` uses `vite-plugin-electron` to build
`electron/main.ts` and the `preload` and `browser-preload` scripts into
`dist-electron/`; `package.json` points `main` at `dist-electron/main.js`).
Develop it only through `bun run dev` from the repository root, which gives each
checkout an isolated profile, sign-in, ports and single-instance lock (see
[Local development](../operations/local-development.md)).

<!-- openwiki: mermaid parse failed and this diagram was converted to a text fence so it does not break rendering. Fix the diagram source and restore the mermaid fence. Parser error: Heuristic: an unescaped angle bracket inside a label breaks rendering; rephrase the label. -->

```text
flowchart LR
  subgraph Renderer["Renderer (src/)"]
    UI[React views<br/>TanStack Query]
  end
  subgraph Preload["Preload (electron/preload.ts)"]
    API["window.api<br/>(contextBridge)"]
  end
  subgraph Main["Main process (electron/)"]
    CH[channel maps<br/>ipcMain.handle]
    ACC[auth-session<br/>api-endpoint]
    AG[agent/*<br/>chat streams]
    LR[local runtime<br/>+ device tunnel]
    OS[k8s, terminals,<br/>browser sessions, updater]
  end
  B[(Backend)]
  UI --> API --> CH
  CH --> ACC
  CH --> AG --> B
  CH --> OS
  LR --> B
  AG -. 'agent:event' .-> UI
```

## Processes and responsibilities

- **Main process** (`electron/`): owns the signed-in account and backend choice
  ([endpoint and sign-in](api-endpoint-and-sign-in.md)), makes every backend
  call, streams agent turns ([chat UI](agent-chat-ui.md)), runs the
  [local runtime](local-runtime.md) and device tunnel, and integrates with the OS
  (Kubernetes clients and port-forwards, pod exec, SSH and local terminals, file
  transfer, browser sessions, menus, notifications, keychain, auto-update).
- **Preload** (`electron/preload.ts`): merges per-area API objects from
  `electron/preload-parts/api-*.ts` (agent, team, k8s, cloud accounts, databases,
  device, vault, webhooks, …) and exposes them as `window.api` with
  `contextBridge.exposeInMainWorld`. `export type API = typeof api` gives the
  renderer a typed surface.
- **Renderer** (`src/`): React views and components; it never touches Node or
  the network directly for backend data. Its conventions (Base UI, toasts,
  TanStack Query, i18n) are covered in [agent chat UI](agent-chat-ui.md).
  The attachment and offline-draft bridge is also restricted to the app main frame.
  File progress events carry no presigned destination. Local draft commands are bound
  to the signed-in hub and account, and refuse persistence when operating-system
  encryption is unavailable.

- **Browser preload** (`electron/browser-preload.ts`): a separate preload for
  the built-in browser's web contents.

## IPC

Request/response IPC is organised as **channel maps**: objects whose keys are
channel names such as `agent:start`, `app:setApiEndpoint` or
`agent:resolveDecision` and whose values are handlers
(`electron/main/channels-*.ts`). `main.ts` spreads them into one
`channels` object and registers each with `ipcMain.handle`. Push events from
main to renderer use `webContents.send` on named channels (for example
`agent:event` for chat streams, `app:nativeThemeUpdated` for theme changes),
subscribed through the preload.

## Startup

The [packaged smoke test](../testing/testing-strategy.md#desktop) uses a
separate temporary profile. `app-paths.ts` validates the requested root
before setting writable paths. The updater skips checks and installation
in this mode so the build under test does not change during the run.

The renderer loads `Workspace` as a separate chunk so the first screen does
not need to parse the chat panels, Markdown renderer and integration dialogs.
When `startupAuth()` confirms a signed-in session, `src/App.tsx` starts
fetching the chunk before React requests it. The splash covers the wait.
`src/mexerica/startup-chunk.test.ts` checks that no static import path from
the entry point pulls the workspace back into the initial bundle.

`electron/main.ts`:

1. **`main/app-paths.ts` is imported first.** It sets the app name and the
   `userData` directory before any other module reads it; reading it creates the
   directory, so a reordered import would silently use Electron's default name.
   A build packaged with a different `productName` keeps its own profile beside
   the installed app. `app-paths.test.ts` fails if the import moves.
2. Command-line switches that must precede readiness (macOS scroll bounce; a
   DevTools/CDP port only when `ATLAS_DEV_CDP_PORT` is set by the dev launcher).
3. Registers the `mexerica://` protocol client in packaged builds (dev builds do
   not steal it unless explicitly opted in) and the app scheme.
4. Takes the **single-instance lock**: a second launch (for example a deep link
   on Windows/Linux) is delivered to the running window via `second-instance`;
   macOS delivers links via `open-url`. On a cold start on Windows or Linux, the
   app reads the link from its command line. Deep links are queued until a
   window can take them (`main/deep-links.ts`).
5. On `whenReady`: routes Node fetch through Chromium's network stack, sets up
   browser sessions and webview guards, warms the shell environment, starts
   analytics, resolves the system proxy for backend sockets and then starts the
   local runtime, applies theme and icon, installs the menu and locale, restores
   saved windows, and starts update and changelog polling.
6. Registers all IPC channel maps.

### Public chat drafts and rollback

A public chat link opens a draft. The composer shows attachment names and
types without reading the files. To read an image for its preview, the user
must request that preview. Sending the draft also lets the app read its
attachments. Files selected inside the app keep their usual previews.

The composer saves unconfirmed attachment references separately from the file
list that earlier Desktop versions read (`composerDrafts.ts`). If you roll
back on the same profile, the older app can restore the text and confirmed
attachments, but it cannot see or read the unconfirmed attachments. If it
rewrites the draft store, those references can be lost. This does not delete
the original files.

## Skyberga host

The shared contract in `packages/skyberga` defines messages and validators.
Electron main owns capture, execution and transport. The overlay subscribes
to session snapshots; it does not decide authorization. Changing the active
session or revoking consent invalidates prior decisions. Provider settings
are chosen explicitly; an existing connection is not selected automatically.
An uncertain action outcome is not retried automatically. See
[Mac session modes](local-runtime.md#skyberga-on-macos).

For decisions through OpenRouter, the person can choose between two options
in Skyberga settings. The selection survives restarts and switching sources
without changing the direct provider preference. Changing it clears the
previous connection test and invalidates pending decisions and session
consent. Switching back cannot restore a late test result.

## Image analysis

Desktop lists compatible local connections without contacting a provider.
A direct saved card can work without an external CLI profile. After consent,
the main process checks the selected connection, image type and size before
sending the image and question to the selected endpoint. A changed card,
account switch or cancellation invalidates the pending result. A failed
request does not fall back to another connection.

## Typed Vault entries

### Device-local one-time codes

The optional login setup is off by default. `MEXERICA_VAULT_TOTP` requires
a packaged Windows app on Windows 10 version 2004 or later and a supported
secure store. macOS and Linux do not offer setup. The separate setup window
is tied to the selected login revision. The code setup remains on this
computer, outside the synchronized entry. Removing the login removes its
local setup as well. Screen and browser capture streams pause during setup.

### Device approval and documents

Desktop hides [Vault restart](../backend/data-model-and-persistence.md#starting-the-vault-again)
when the server does not advertise it. On a supported server the user must
acknowledge the loss warning before verification. The main process keeps
the pending key separate until it confirms enrollment. A refused restart
does not replace the previous key.

For [device approval](../backend/data-model-and-persistence.md#device-confirmation),
the main process handles the one-time proof and retries the operation.
Settings distinguishes removing this computer from ending another device's
session. Older servers can omit `sessionEnded`; absence is not confirmation
that a session ended.

Settings → Vault shows typed entries when the server advertises
[version 2](../backend/data-model-and-persistence.md#typed-entries). Search or
filter entries, open details, and reveal a masked field individually. Leaving
a masked field blank on edit preserves its value. The main process handles
copying and later clears the clipboard only if its contents are unchanged.
Opening the Vault or removing a device triggers pending key rotation.

When [document files](../backend/data-model-and-persistence.md#vault-document-files)
are supported, Desktop accepts PDF, JPEG or PNG files up to 10 MiB. The main
process checks the file contents and encrypts the bytes. The window receives
a selection handle and file name, not the bytes or key. Editing preserves the
file unless replaced. Saving a local copy requires the person's confirmation.

## Voice call consent

Desktop groups voice settings into five blocks, and the deployment passes the
new voice settings version through the recipe.

Desktop treats the provider's terms separately from allowing a Gemini call
to reach the Bot. It waits for a choice only when the server advertises a
supported version and the person has not yet answered. Either answer allows
the call to start; only an explicit yes authorizes Bot participation. A
missing or unrecognized choice does not block the call or grant permission.
Change the choice under **Settings → Voice**. The microphone uses echo
cancellation, but can still pick up other people nearby. See also
[Android](../clients/android.md#gemini-calls-and-the-bot) and
[iOS](../clients/ios.md#live-calls).

## Project commands

The command editor shows the effective folder and submits the executable
and arguments separately. Each worktree has its own running instance.
Repeated starts are deduplicated. After three restarts within a minute,
another exit blocks automatic restarts until a manual reset. Stopping during
the wait cancels the retry. Reopening the output panel replays text.
The main process checks the originating window and team before dispatch.

## Local Bot records prototype

The storage preview in `test-fixtures/projects/dados.tsx` is separate from
the shipped settings UI. It uses local SQLite records and filters a snapshot
by source, record, Bot or dataset. Storage totals count shared files once,
include sidecars and do not add reusable database pages a second time.

Cleanup requires a current preview and one-use human confirmation. The
store rechecks permissions and data under an exclusive transaction. An edit
can invalidate the preview even if the row count is unchanged. A revoked
permission rolls the transaction back. Removing a file requires separate
confirmation. Signing out invalidates access without deleting the records.

## Local port and resource diagnostics

The Electron main process tracks port conflicts from local commands and
terminals. A conflict opens an inspector for the process listening on that
port. Partial results remain visible; an unavailable inspection is not
reported as an empty port. Stopping a process requires confirmation and
a fresh check that the same process still occupies the port.

Sustained CPU pressure and thermal events can raise a local notice. Desktop
offers controls only for eligible processes it tracks. Pause and resume
are unavailable on Windows. Dismissing the notice does not lose the resume
control: reopen it from the indicator. This local monitoring is separate
from uploading diagnostic reports.

## Diagnostics and usage

Crash reporting and usage analytics are off by default. A missing or unreadable
preference does not opt the person in. The Privacy setting is local to this
computer. Turning it off stops usage analytics and disables further crash
uploads immediately. Restart Desktop to begin sending crash reports after
opting in again. An older client may mark an upload for discard. See
[desktop crash metadata](../backend/data-model-and-persistence.md#desktop-crash-metadata).

## Updates and quitting

- `main/updater*.ts` and `main/auto-update*.ts` use `electron-updater`. Auto
  update installs a downloaded update by itself only when no agent task runs on
  this computer and nobody has touched it for a while, unless the owner turned it
  off.
- `teardownOnQuit` runs at `will-quit` (a window can still cancel a quit after
  `before-quit`): it cancels pending OAuth installs, stops port-forwards, closes
  SSH, local and runtime terminals and runtime desktops, closes pod exec sessions
  (waiting briefly so privileged node-shell pods are deleted), flushes analytics
  and stops the local runtime.

## Windows and web content

Windows are restored from saved window sessions (`main/window-session*.ts`), and
a page can be opened in a new window (`window:open-page`). `main/webview-guard.ts`
decides which popups become real windows (sign-in pages that report back to their
opener) and constrains embedded web content; `main/browser-sessions.ts` gives the
built-in browser its own sessions, downloads and Chrome extensions.

### Live artifacts

Live artifacts and thumbnails stay inside their documents. The live preview
uses the export policy plus approved sources for libraries, styles and fonts.
Other assets must be inline. A click can hand a web or mail link to the app;
the frame cannot navigate the app window. Only the main app page receives
the Desktop API, and the preload disables WebRTC in child frames.
