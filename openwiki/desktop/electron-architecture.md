---
type: architecture
title: Desktop Electron architecture
description: How Mexerica Desktop is built — Vite builds the React renderer and the Electron main and preload scripts; the main process owns accounts, network, local runtime and OS integration and exposes typed channel maps over IPC; the preload bridge exposes `window.api`; plus userData/profile isolation, single-instance deep links, auto-update and quit teardown.
tags: [desktop, electron, ipc, preload, architecture]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:04:47.303Z
sources:
  - id: openwiki-source-fd6c3250f9cfa989e9a41618
    resource: repo://apps/backend/src/routes/desktop-crash-reports.ts
  - id: openwiki-source-0b9e87afc071b4c108653e48
    resource: repo://apps/desktop/electron/analytics.ts
  - id: openwiki-source-05ac5031e5ccadb8bfe1541c
    resource: repo://apps/desktop/electron/crash-reporter.ts
  - id: openwiki-source-d2a9867ccc1417fd80a2b113
    resource: repo://apps/desktop/electron/local-diagnostics/port-inspector.ts
  - id: openwiki-source-eafeed1669df7adc42f8b0ae
    resource: repo://apps/desktop/electron/local-diagnostics/process-actions.ts
  - id: openwiki-source-234b0115ee4a03e0d6dce57b
    resource: repo://apps/desktop/electron/main.ts
  - id: openwiki-source-4b70f331f2e90d5ca23cc156
    resource: repo://apps/desktop/electron/main/app-paths.ts
  - id: openwiki-source-e02271d06aac3393d411adf4
    resource: repo://apps/desktop/electron/main/auto-update.ts
  - id: openwiki-source-b3c2f7dbc95981f356116725
    resource: repo://apps/desktop/electron/main/env.ts
  - id: openwiki-source-b7d2ab453d7a6b7a4a189aaf
    resource: repo://apps/desktop/electron/main/instance-lock.ts
  - id: openwiki-source-611a49db8e65b1b836d2bf03
    resource: repo://apps/desktop/electron/main/mexerica/chat-images/image-dispatch.ts
  - id: openwiki-source-87a84b418bf0af98a0ebf99b
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/decision-credentials.test.ts
  - id: openwiki-source-5c2f5e7a6aacdbdfadfa5b08
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/session-controller.test.ts
  - id: openwiki-source-949fc65f9ea54a498d0541b8
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/work.ts
  - id: openwiki-source-ac0ee003af4e1b60ad7d23d6
    resource: repo://apps/desktop/electron/main/mexerica/vision/service.ts
  - id: openwiki-source-4dc1f0e04b7ba7c1b387551b
    resource: repo://apps/desktop/electron/main/updater.ts
  - id: openwiki-source-c89e71cd66e171bb8fece57d
    resource: repo://apps/desktop/electron/mexerica/bot-data/local.ts
  - id: openwiki-source-83f837cd4d5c72d87bca21e9
    resource: repo://apps/desktop/electron/mexerica/offline-outbox-channels.ts
  - id: openwiki-source-b5a32d1a151ff7c8d55b1808
    resource: repo://apps/desktop/electron/mexerica/offline-outbox-store.ts
  - id: openwiki-source-8e6c9cd73d23d17143533c2c
    resource: repo://apps/desktop/electron/mexerica/vault-approval.ts
  - id: openwiki-source-c270b98e4653ad3966013d4e
    resource: repo://apps/desktop/electron/mexerica/vault-entries/channels.ts
  - id: openwiki-source-361f58b35335dd828898ade4
    resource: repo://apps/desktop/electron/mexerica/vault-entries/file.ts
  - id: openwiki-source-2276cdea9e348baf2000f3e5
    resource: repo://apps/desktop/electron/mexerica/vault-entries/files.ts
  - id: openwiki-source-044a8278d8697bb523f65329
    resource: repo://apps/desktop/electron/mexerica/vault-entries/preload.ts
  - id: openwiki-source-1e082ea96149b1a715b3d1b1
    resource: repo://apps/desktop/electron/mexerica/vault-restart-pending.ts
  - id: openwiki-source-8094e026dc012fc4a01c5fd8
    resource: repo://apps/desktop/electron/mexerica/vault-restart.ts
  - id: openwiki-source-ec6457d5650809bd611a93a5
    resource: repo://apps/desktop/electron/mexerica/vault-totp/capture-guard.ts
  - id: openwiki-source-e42f14754551796d11e71114
    resource: repo://apps/desktop/electron/mexerica/vault-totp/platform.ts
  - id: openwiki-source-3409bf2b8396ced7b7120057
    resource: repo://apps/desktop/electron/mexerica/voice-relay.ts
  - id: openwiki-source-50d31494bb281455818c92a1
    resource: repo://apps/desktop/electron/preload-parts/subframe-lock.ts
  - id: openwiki-source-ecfa3ecbcd2377c4bfab181b
    resource: repo://apps/desktop/electron/preload.ts
  - id: openwiki-source-796ab7285515eff54ddaef56
    resource: repo://apps/desktop/electron/project-workspaces/process-manager.ts
  - id: openwiki-source-03ada66e505a00a113966c6c
    resource: repo://apps/desktop/electron/project-workspaces/restart-policy.ts
  - id: openwiki-source-bd419873501c28f93dc23d21
    resource: repo://apps/desktop/package.json
  - id: openwiki-source-e2c679277ca2dfd665874b17
    resource: repo://apps/desktop/src/App.tsx
  - id: openwiki-source-5eb6df79c853b451080a5577
    resource: repo://apps/desktop/src/components/agent/artifacts/artifactSandbox.ts
  - id: openwiki-source-042be3214e1be12495cbc1e3
    resource: repo://apps/desktop/src/mexerica/bot-data/StorageActions.tsx
  - id: openwiki-source-a6e2f83a1f7437f3bb6ae0f3
    resource: repo://apps/desktop/src/mexerica/computers/LocalPressureNotice.tsx
  - id: openwiki-source-d7e6bc58ebd82a421c10709b
    resource: repo://apps/desktop/src/mexerica/skyberga/SkybergaSettings.test.tsx
  - id: openwiki-source-9357cb173aab298bc6da6c64
    resource: repo://apps/desktop/src/mexerica/startup-chunk.test.ts
  - id: openwiki-source-ab02efb78539ee5e39d57a44
    resource: repo://apps/desktop/src/mexerica/vault-entries/EntryDetail.tsx
  - id: openwiki-source-60009d5ae27ad444cdb3baa7
    resource: repo://apps/desktop/src/mexerica/vault-entries/VaultEntries.tsx
  - id: openwiki-source-d8116ea778261e1b88ca22c7
    resource: repo://apps/desktop/src/mexerica/vault-restart/VaultRestart.tsx
  - id: openwiki-source-f68f373e4dc3ac706efd7bce
    resource: repo://apps/desktop/src/mexerica/voice/live-call/audio.ts
  - id: openwiki-source-6ad55f178710c5e09335dd3d
    resource: repo://apps/desktop/src/mexerica/voice/live-call/gemini-bot.ts
  - id: openwiki-source-540f89b2e13706ed5c4d9ed4
    resource: repo://apps/desktop/vite.config.ts
  - id: openwiki-source-01c938e4055ddc2579bbd73c
    resource: repo://deploy/mexerica/docker-compose.override.yml
  - id: openwiki-source-be356e181b38160067d73766
    resource: repo://deploy/mexerica/env.exemplo
  - id: openwiki-source-aab9686110f005bf052f20d4
    resource: repo://packages/skyberga/src/providers.test.ts
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop Electron architecture

Mexerica Desktop (`apps/desktop`) is an Electron app with a React renderer,
built with Vite (`vite.config.ts` uses `vite-plugin-electron` to build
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
  [local runtime](local-runtime.md) and device tunnel, and integrates with the
  OS (Kubernetes clients and port-forwards, pod exec, SSH and local terminals,
  file transfer, browser sessions, menus, notifications, keychain, auto-update).
- **Preload** (`electron/preload.ts`): merges per-area API objects from
  `electron/preload-parts/api-*.ts` (agent, team, k8s, cloud accounts,
  databases, device, vault, webhooks, …) and exposes them as `window.api` with
  `contextBridge.exposeInMainWorld`. `export type API = typeof api` gives the
  renderer a typed surface.
- **Renderer** (`src/`): React views and components; it never touches Node or
  the network directly for backend data. Its conventions (Base UI, toasts,
  TanStack Query, i18n) are covered in [agent chat UI](agent-chat-ui.md). The
  attachment and offline-draft bridge is also restricted to the app main frame.
  Local draft commands are bound to the signed-in hub and account, and refuse
  persistence when operating-system encryption is unavailable.

- **Browser preload** (`electron/browser-preload.ts`): a separate preload for
  the built-in browser's web contents.

## IPC

Request/response IPC is organised as **channel maps**: objects whose keys are
channel names such as `agent:start`, `app:setApiEndpoint` or
`agent:resolveDecision` and whose values are handlers
(`electron/main/channels-*.ts`). `main.ts` spreads them into one `channels`
object and registers each with `ipcMain.handle`. Push events from main to
renderer use `webContents.send` on named channels (for example `agent:event` for
chat streams, `app:nativeThemeUpdated` for theme changes), subscribed through
the preload.

## Startup

The [packaged smoke test](../testing/testing-strategy.md#desktop) uses a
separate temporary profile. `app-paths.ts` validates the requested root before
setting writable paths. The updater skips checks and installation in this mode
so the build under test does not change during the run.

The renderer loads `Workspace` as a separate chunk so the first screen does not
need to parse the chat panels, Markdown renderer and integration dialogs. When
`startupAuth()` confirms a signed-in session, `src/App.tsx` starts fetching the
chunk before React requests it. The splash covers the wait.
`src/mexerica/startup-chunk.test.ts` checks that no static import path from the
entry point pulls the workspace back into the initial bundle.

`electron/main.ts`:

1. **`main/app-paths.ts` is imported first.** It sets the app name and the
   `userData` directory before any other module reads it; reading it creates the
   directory, so a reordered import would silently use Electron's default name.
   The profile name comes from the build identity. `app-paths.test.ts` fails if
   the import moves.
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

A public chat link opens a draft. The composer shows attachment names and types
without reading the files. To read an image for its preview, the user must
request that preview. Sending the draft also lets the app read its attachments.
Files selected inside the app keep their usual previews.

The composer saves unconfirmed attachment references separately from the file
list that earlier Desktop versions read (`composerDrafts.ts`). If you roll back
on the same profile, the older app can restore the text and confirmed
attachments, but it cannot see or read the unconfirmed attachments. If it
rewrites the draft store, those references can be lost. This does not delete the
original files.

## Skyberga host

The shared contract in `packages/skyberga` defines messages and validators.
Electron main owns capture, execution and transport. The overlay subscribes to
session snapshots; it does not decide authorization. Changing the active session
or revoking consent invalidates prior decisions. Provider settings are chosen
explicitly; an existing connection is not selected automatically. An uncertain
action outcome is not retried automatically. See
[Skyberga](../features/skyberga.md).

For decisions through OpenRouter, the person can choose between two options in
Skyberga settings. The selection survives restarts and switching sources without
changing the direct provider preference. Changing it clears the previous
connection test and invalidates pending decisions and session consent. Switching
back cannot restore a late test result.

## Image analysis

Desktop lists compatible local connections without contacting a provider. A
direct saved card can work without an external CLI profile. After consent, the
main process checks the selected connection, image type and size before sending
the image and question to the selected endpoint. A changed card, account switch
or cancellation invalidates the pending result. A failed request does not fall
back to another connection.

## Typed Vault entries

### Device-local one-time codes

The optional login setup is off by default. `MEXERICA_VAULT_TOTP` requires a
packaged Windows app on Windows 10 version 2004 or later and a supported secure
store. macOS and Linux do not offer setup. The separate setup window is tied to
the selected login revision. The code setup remains on this computer, outside
the synchronized entry. Removing the login removes its local setup as well.
Screen and browser capture streams pause during setup.

### Device approval and documents

Desktop hides
[Vault restart](../backend/data-model-and-persistence.md#starting-the-vault-again)
when the server does not advertise it. On a supported server the user must
acknowledge the loss warning before verification. The main process keeps the
pending key separate until it confirms enrollment. A refused restart does not
replace the previous key.

For
[device approval](../backend/data-model-and-persistence.md#device-confirmation),
the main process handles the one-time proof and retries the operation. Settings
distinguishes removing this computer from ending another device's session. Older
servers can omit `sessionEnded`; absence is not confirmation that a session
ended.

Settings → Vault shows typed entries when the server advertises
[version 2](../backend/data-model-and-persistence.md#typed-entries). Search or
filter entries, open details, and reveal a masked field individually. Leaving a
masked field blank on edit preserves its value. The main process handles copying
and later clears the clipboard only if its contents are unchanged. Opening the
Vault, or a device leaving, triggers pending key rotation.

When
[document files](../backend/data-model-and-persistence.md#vault-document-files)
are supported, Desktop accepts PDF, JPEG or PNG files up to 10 MiB. The main
process checks the file contents and encrypts the bytes. The window receives a
selection handle and file name, not the bytes or key. Editing preserves the file
unless replaced. Saving a local copy requires the person's confirmation.

## Voice call consent

The deployment passes the voice settings version (`MEXERICA_VOICE_SETTINGS_V2`)
through the recipe.

Desktop treats the provider's terms separately from allowing a Gemini call to
reach the Bot. It asks before the call only when the server offers the choice
and the person has not answered it. Either answer, or a failure to read the
choice, lets the call start; only an explicit yes lets it reach the Bot. Change
the choice under **Settings → Voice**. The microphone uses echo cancellation,
but can still pick up other people nearby. See also
[Android](../clients/android.md#gemini-calls-and-the-bot) and
[iOS](../clients/ios.md#live-calls).

## Project commands

The command editor shows the effective folder and submits the executable and
arguments separately. Each worktree has its own running instance. Repeated
starts are deduplicated. After three restarts within a minute, another exit
blocks automatic restarts until a manual reset. Stopping during the wait cancels
the retry. Reopening the output panel replays text. The main process checks the
originating window and team before dispatch.

## Local Bot records prototype

The storage preview in `test-fixtures/projects/dados.tsx` is separate from the
shipped settings UI. It uses local SQLite records and filters a snapshot by
source, record, Bot or dataset.

Cleanup requires a current preview and one-use human confirmation. The store
rechecks permissions and data under an exclusive transaction. An edit can
invalidate the preview even if the row count is unchanged. A revoked permission
rolls the transaction back. Removing a file requires separate confirmation.

## Local port and resource diagnostics

The Electron main process tracks port conflicts from local commands and
terminals. A conflict opens an inspector for the process listening on that port.
Partial results remain visible; an unavailable inspection is not reported as an
empty port. Stopping a process requires confirmation and a fresh check that the
same process still occupies the port.

Sustained CPU pressure and thermal events can raise a local notice. Desktop
offers controls only for eligible processes it tracks. Pause and resume are
unavailable on Windows. Dismissing the notice does not lose the resume control:
reopen it from the indicator. This local monitoring is separate from uploading
diagnostic reports.

## Diagnostics and usage

Crash reporting is off by default. Usage data is a separate choice, also off
until the person turns it on, and is sent only while the backend is Mexerica
Cloud. A missing or unreadable preference does not opt the person in. The
Privacy setting is local to this computer. Turning it off disables further crash
uploads immediately. Restart Desktop to begin sending crash reports after opting
in again. An upload the client marks as off is discarded. See
[desktop crash metadata](../backend/data-model-and-persistence.md#desktop-crash-metadata).

## Updates and quitting

- `main/updater*.ts` and `main/auto-update*.ts` use `electron-updater`. Auto
  update installs a downloaded update by itself only when no agent task runs on
  this computer and nobody has touched it for a while, unless the owner turned
  it off.
- `teardownOnQuit` runs at `will-quit` (a window can still cancel a quit after
  `before-quit`): it cancels pending integration installs, stops port-forwards,
  closes SSH, local and runtime terminals and runtime desktops, closes pod exec
  sessions (waiting briefly so privileged node-shell pods are deleted), flushes
  analytics and stops the local runtime.

## Windows and web content

Windows are restored from saved window sessions (`main/window-session*.ts`), and
a page can be opened in a new window (`window:open-page`).
`main/webview-guard.ts` decides which popups become real windows (sign-in pages
that report back to their opener) and constrains embedded web content;
`main/browser-sessions.ts` gives the built-in browser its own sessions,
downloads and Chrome extensions.

### Live artifacts

Live artifacts and thumbnails stay inside their documents. The live preview uses
the export policy plus approved sources for libraries, styles and fonts. Other
assets must be inline. A click can hand a web or mail link to the app; the frame
cannot navigate the app window. Only the main app page receives the Desktop API,
and the preload disables WebRTC in child frames.
