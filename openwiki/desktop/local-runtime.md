---
type: subsystem
title: Desktop local runtime
description: The agent runtime Mexerica Desktop (and the CLI) runs on a person's own computer — how prepare.mjs stages OpenAB and patched ACP adapters per platform, which runtime-image files are shared, how the main process runs OpenAB on loopback and holds the reverse tunnel, local exec/browser/Computer Use tools, credential refresh, skills sync and Box desktops.
tags: [desktop, local-runtime, openab, tunnel, computer-use]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-e4d43c1ed4057fb5a84a92a3
    resource: repo://apps/backend/src/mexerica/computer-use/cua-guard.test.ts
  - id: openwiki-source-86532929405859c57d97507a
    resource: repo://apps/backend/src/mexerica/engine/choice.ts
  - id: openwiki-source-b215886f407eca9a35f4591a
    resource: repo://apps/backend/src/mexerica/engine/switch.test.ts
  - id: openwiki-source-c890698005169e0b1ac33da9
    resource: repo://apps/backend/src/mexerica/skyberga/session-policy.test.ts
  - id: openwiki-source-50653d85dd136bcea03c759a
    resource: repo://apps/desktop/README.md
  - id: openwiki-source-b5dfc47688ca693992bb8349
    resource: repo://apps/desktop/chrome-extension/README.md
  - id: openwiki-source-adf43c63b2f4630c547ee52b
    resource: repo://apps/desktop/electron/main/local-runtime/browser-tabs.test.ts
  - id: openwiki-source-578e2ba315b96af1793f9fd1
    resource: repo://apps/desktop/electron/main/local-runtime/device-credential.ts
  - id: openwiki-source-2b69b94ebd4065d08953c3b2
    resource: repo://apps/desktop/electron/main/local-runtime/mac-pid-input.test.ts
  - id: openwiki-source-4efaca6e8acf99676036fdaf
    resource: repo://apps/desktop/electron/main/local-runtime/mac-pid-input.ts
  - id: openwiki-source-73906fac8b6515cd5c734008
    resource: repo://apps/desktop/electron/main/local-runtime/shell-guard.ts
  - id: openwiki-source-100c177aac075b38fe5e8795
    resource: repo://apps/desktop/electron/main/local-runtime/tunnel-client.ts
  - id: openwiki-source-a20bd8a70ba44116b4359ae7
    resource: repo://apps/desktop/electron/main/local-runtime/windows-input.test.ts
  - id: openwiki-source-f53697301ae061d24be764c8
    resource: repo://apps/desktop/electron/main/mexerica/chrome-agent/channels.ts
  - id: openwiki-source-c57b5a1a8bcf06c3fea85001
    resource: repo://apps/desktop/electron/main/mexerica/chrome-agent/sessions.test.ts
  - id: openwiki-source-9b6295e4c1fd987b58e95525
    resource: repo://apps/desktop/electron/main/mexerica/engine/catalog-models.ts
  - id: openwiki-source-786675a9387180a98593cbae
    resource: repo://apps/desktop/electron/main/mexerica/engine/catalog.test.ts
  - id: openwiki-source-8b38cc7e3923515434a0ac92
    resource: repo://apps/desktop/electron/main/mexerica/engine/platform.test.ts
  - id: openwiki-source-e09c2f82a1807f6c8856e778
    resource: repo://apps/desktop/electron/main/mexerica/engine/updates.test.ts
  - id: openwiki-source-8a5dfc06a14bbd0d90a78922
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/README.md
  - id: openwiki-source-b422b35efb3f45a2b40e999a
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/instant.ts
  - id: openwiki-source-d0991fe8df82ea738fbd072b
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/preferences.ts
  - id: openwiki-source-5449e35cb1c13ce2f24bb652
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/quick-voice.ts
  - id: openwiki-source-e8c17c0a3f0d6b75946f5b2f
    resource: repo://apps/desktop/electron/main/mexerica/skyberga/safety-gate.ts
  - id: openwiki-source-2a0ad4af496f0ca54f89e5cd
    resource: repo://apps/desktop/electron/mexerica/cua-browser-policy.test.ts
  - id: openwiki-source-e6437f32cdedd2179375d84b
    resource: repo://apps/desktop/electron/mexerica/cua-policy.test.ts
  - id: openwiki-source-b21430e910cb7a01048d5093
    resource: repo://apps/desktop/electron/mexerica/engine-choice.test.ts
  - id: openwiki-source-82251cbbab0550e6f9c318f8
    resource: repo://apps/desktop/electron/mexerica/engine-updates.test.ts
  - id: openwiki-source-c30541910350ccd3eef2c82b
    resource: repo://apps/desktop/electron/mexerica/own-desktop.ts
  - id: openwiki-source-ca1ec6f5a8d733eb85bf1e71
    resource: repo://apps/desktop/local-runtime/bundle-stamp.mjs
  - id: openwiki-source-c22740e303d3810ecef5ed9c
    resource: repo://apps/desktop/local-runtime/mac-screen-host.swift
  - id: openwiki-source-aef1e7a047bf614d0f724ba3
    resource: repo://apps/desktop/local-runtime/mac-screen-host.test.mjs
  - id: openwiki-source-d27618a5d9a03a99152b3e44
    resource: repo://apps/desktop/local-runtime/prepare.mjs
  - id: openwiki-source-e0630785f01ee1df340a94fc
    resource: repo://apps/desktop/local-runtime/skills-sync.mjs
  - id: openwiki-source-2840e42c41ceadd1ec81dcdb
    resource: repo://apps/desktop/local-runtime/skyberga-overlay.swift
  - id: openwiki-source-37e8e78ceda4765e41f343ab
    resource: repo://apps/desktop/src/components/sidebar/NewChatButton.test.tsx
  - id: openwiki-source-2837bc36f7bf4b5e607e75ba
    resource: repo://apps/desktop/src/mexerica/ai-for-bots/ProgramsPart.test.tsx
  - id: openwiki-source-3fc0d99c41755188632b9185
    resource: repo://apps/desktop/src/mexerica/ai-for-bots/ProgramsPart.tsx
  - id: openwiki-source-e5d71bc94f9bd1b7e8522396
    resource: repo://apps/desktop/src/mexerica/availability.ts
  - id: openwiki-source-2418f8d01d4c52268aae2415
    resource: repo://apps/desktop/src/mexerica/connect-ai/ConnectAiSection.tsx
  - id: openwiki-source-2f1f4df716c70b7b5042af04
    resource: repo://apps/desktop/src/mexerica/connect-ai/LegacyConnectionActions.tsx
  - id: openwiki-source-e80d3a0991ed10049e3fed6a
    resource: repo://apps/desktop/src/mexerica/connect-ai/ManagedWithoutEngine.test.tsx
  - id: openwiki-source-98c7bba24485f13345d6e20a
    resource: repo://apps/desktop/src/mexerica/device-apps/DestinationList.tsx
  - id: openwiki-source-4f346cbd743b8841c50465ef
    resource: repo://apps/desktop/src/mexerica/device-apps/DeviceAppsSection.tsx
  - id: openwiki-source-19ef12f26f83b6f520f76bfe
    resource: repo://apps/desktop/src/mexerica/device-apps/destinations.test.ts
  - id: openwiki-source-903e885ebb11d31eed81f3a4
    resource: repo://apps/desktop/src/mexerica/device-apps/model.test.ts
  - id: openwiki-source-beb1723deffc2757a4ba9b32
    resource: repo://apps/desktop/src/mexerica/engine/newBot.test.ts
  - id: openwiki-source-a97d0ea3266f26aab53e5f80
    resource: repo://apps/desktop/src/mexerica/settings/catalog.test.ts
  - id: openwiki-source-ee42d71ec1a330b504844365
    resource: repo://apps/desktop/src/mexerica/skyberga/PointAndAskCard.test.tsx
  - id: openwiki-source-6eab5fa8d0b79a47916f1d07
    resource: repo://apps/desktop/src/mexerica/skyberga/SkybergaLive.test.tsx
  - id: openwiki-source-9a50a16d6502e15721bb5e4f
    resource: repo://apps/desktop/src/views/settings/NativeControlSection.test.tsx
  - id: openwiki-source-e0004e1ba315759ff20e35c0
    resource: repo://apps/desktop/src/views/settings/NativeControlSection.tsx
  - id: openwiki-source-71b0b12476e67ad8d66fe9aa
    resource: repo://apps/desktop/src/views/useLiveDesktop.test.tsx
  - id: openwiki-source-d333aedc67e10982de271e9f
    resource: repo://apps/extension/README.md
  - id: openwiki-source-67805057d6901175c74f9b78
    resource: repo://docs/mexerica/engine-desktop.md
  - id: openwiki-source-f6bdc63133f5484c3eb22ed9
    resource: repo://packages/skyberga/README.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Desktop local runtime

A person's computer can be a Mexerica runtime: the Claude Code, Codex and other
agent CLIs installed there show up as agents in every team they belong to (see
[Devices, Boxes and runtime catalog](../backend/devices-and-runtimes.md)). The
same bundle runs inside Desktop and under the CLI's `mexerica agent` (see
[CLI](../clients/cli.md)).

## The bundle

`apps/desktop/local-runtime/prepare.mjs` stages what ships inside the app, per
target:

```
build/local-runtime/<platform>-<arch>/{openab[.exe], adapters/<agent>/, manifest.json}
```

- **OpenAB** is built from `apps/runtime/openab` with Rust unless `--openab` or
  `NUPHOS_OPENAB_BINARY` supplies a binary. The build is cached in
  `~/.cache/nuphos`, shared by every checkout on the machine. Without
  `--require`, a target that cannot get an OpenAB binary is staged without one and
  the app reports the local runtime as unavailable in that build.
- **Adapters** are the runtime image's ACP adapters, patched exactly as the image
  patches them (`adapter-patches.mjs`).
- The macOS and Windows bundles also ship a pinned Cua Driver for Computer Use.

`bundle-stamp.mjs` lists `RUNTIME_SOURCES` — the authoritative set of files from
`apps/runtime/image/` the local runtime reuses (runtime defaults, login programs,
`acp-shim.mjs`, the MCP HTTP bridge, `runtime-guard.sh`, `session-home.mjs`,
reply-image helpers, …). The stamp digests these and the OpenAB tree, so a
changed source produces a new bundle. Check the staged bundle for missing
files, `runtime-guard.sh` and the inlined session-home helpers when changing shared sources
(see [Runtime image](../runtime/runtime-image.md#shared-with-the-desktop-local-runtime)).

## Embedded engine

Mexerica Engine is enabled by default in Desktop builds, not an update to an installed
CLI. Desktop runs a verified JavaScript module with its bundled Electron.
The module and notices have separate integrity checks. A missing or modified
module makes the engine unavailable. External CLI updates, profiles and
sign-out are independent. Do not put the embedded directory on `PATH`.

Registration requires a signed-in session and a compatible
[backend](../operations/self-hosting-deployment.md#embedded-engine-availability).
A new local [Bot](../backend/bots.md#choosing-an-engine) prefers a ready
embedded profile unless the user explicitly chose another runtime.
Existing Bots are not migrated automatically.

See the [packaging guide](../../docs/mexerica/engine-desktop.md) for macOS,
Windows and Linux on x64 and ARM64. x64 requires AVX2; Linux requires
glibc 2.36 or later, not musl. The private Linux host uses Node instead of
Electron and has [separate requirements](../clients/cli.md#private-linux-engine-host).

### Connecting an AI

**Settings → AI for Bots** combines the former **Connect your AI** and
**Engines** screens. The embedded connection flow creates embedded
profiles only. If the server does
not offer the engine, Desktop explains why the connection is unavailable.
It does not install or start OpenCode as a fallback. Separately configured
programs remain selectable.

Opening the screen checks for installed programs immediately, without
updating them. **Look again** repeats the check. The list shows versions
and distinguishes installed programs from those that need sign-in, are
ready or are already in use. **Use this** asks for confirmation before
adding a signed-in program. Automatic updates have a separate switch.

### Several direct connections

Each direct provider can have several numbered connections. An existing
direct profile appears as connection 1 with its stored credentials and runtime
ID unchanged. Renaming changes only the label. Rotating a key keeps the
profile and model. Adding or deleting a connection creates or removes a
separate profile. Mexerica AI stays a single managed connection.

Each connection keeps its own list of visible models. The owner can search
the provider's models and choose which ones appear for that connection, without
changing the other connections of the same provider.

When the server advertises profile switching, the owner can move an idle Bot
between direct profiles on the same computer without moving its conversation
history. Virtual machines and shared installations are not eligible.

### Reusing an older AI key

An older API connection backed by OpenCode is not offered as an OpenCode choice
for a new Bot. In **Connect your AI**, the owner can approve reusing its saved
key with the embedded Engine on a current server. That creates an Engine
profile that refers to the original credential rather than copying it. Existing
Bots are not moved automatically, and removing the Engine connection leaves the
original credential in place for older Bots. A separately installed OpenCode
program remains a separate runtime.

## Running it

The remote desktop view retries a stalled handshake a limited number of
times. A definitive server refusal displays its reason and stops reconnecting.
When a Bot uses the browser while answering a chat, its tab appears in
that chat's dock. On Windows, the input queue keeps only the latest pending
pointer position and drops stale movement before a click.

`electron/main/local-runtime/` (about 100 modules) runs the bundle inside the
main process:

- **OpenAB on loopback** (`openab-process.ts`, `openab-start.ts`): agent
  runtime listeners stay on `127.0.0.1`; nothing is exposed to the network.
- **Reverse tunnel** (`tunnel-client.ts`, `device-credential.ts`): one
  reconnecting WebSocket to `/agent/devices/<deviceId>/runtime-tunnel` on the
  current backend, opened through the system proxy
  ([backend sockets](api-endpoint-and-sign-in.md#backend-websockets-and-proxies)).
  The backend pings every 5 s and prolonged silence means the socket is dead.
  The backend relays ACP streams, terminals, file transfers, browser and screen
  streams over it (`*-stream.ts`, `tunnel-protocol.ts`).
- **Registration**: a dev window may use Mexerica Cloud but never registers its
  computer there (`deviceRegistrationAllowed`).
- **Agent CLIs** (`agent-cli*.ts`): finds installed CLIs, installs or updates
  them, probes their models and usage, and drives their sign-ins
  (`agent-login.ts`); on macOS Claude Code can reuse the terminal's keychain
  login.
- **Per-conversation homes** (`agent-home.ts`): each conversation gets its own
  CLI home, as on managed runtimes.
- **Credential refresh** (`shell-guard.ts`): the conversation token in the
  spawn-time environment expires after a day, so every shell an agent runs
  re-reads the current one from `OPENAB_CREDENTIALS_DIR` through the image's
  guard — bash via `BASH_ENV`, zsh via `$ZDOTDIR/.zshenv` — with `SHLVL` set so
  Claude Code's socket-stdin shell still loads it.
- **Skills** (`local-runtime/skills-sync.mjs`): a session waits, bounded by a
  timeout, for the team and personal skill bundles before its first turn and
  re-syncs before each later prompt; a current bundle is answered `304` by the
  backend (see [Memory, skills and instructions](../backend/memory-and-skills.md#delivering-skills-to-a-runtime)).
- **Sleep prevention**: optionally keeps a Mac awake while local tasks run.

## Local tools

The backend's `nuphos-tools` surface includes tools that act on the device
(see [ACP bridge](../backend/acp-runtime-bridge.md#mexerica-tools-exposed-to-the-agent)),
relayed by Desktop over the tunnel:

- **`local_exec`** runs commands on the computer; it is gated to the owner's own
  conversations on a selected device with local exec allowed.
- **`local_browser`** lists the workspace's own browser tabs, opens and navigates
  pages, runs JavaScript and takes screenshots through each tab's `webContents`
  (`browser-tabs.ts`); it is gated like `local_exec` and opens no debugging port.
- **`local_cua`** drives a Mac or Windows computer. With `tool`, it runs one tool
  of the bundled Cua Driver; on macOS Desktop runs it embedded so it uses Mexerica's
  own Screen Recording and Accessibility grants. With `code`, it runs the OpenAI
  App's `cua_repl` through the App's own `codex`. Approval prompts appear as the
  conversation's approval card, and an app allowed once stays allowed for that
  conversation. Local Codex also gets `cua_repl` directly when the App's
  Computer Use manifest is installed.
- **Screens**: `mac-screen.ts`, `windows-screen.ts` and `vnc-stream.ts` let
  Desktop and the mobile apps open the computer's screen as a conversation's
  desktop.

The macOS screen host drains pending encoder frames on a separate queue
before ending an encoder session. Closing a viewer does not hold that viewer
alive while frames are in flight.

### Computer Use permissions

Observation permits reading an ordinary app, not clicking, typing or dragging.
Control requires permission on the computer or an owner approval. Password,
keychain and system sign-in apps remain unavailable even in control mode.
An optional app list restricts targets further and requires a computer that
can enforce the list. See [deployment settings](../operations/self-hosting-deployment.md#feature-settings).

### Chrome profile

This section covers the extension bundled with Desktop. For the independent
chat client in `apps/extension`, see [Chrome side panel](../architecture/system-overview.md#chrome-side-panel).

The optional [Chrome extension](../../apps/desktop/chrome-extension/README.md)
uses the selected profile's existing sign-in. Choose **Settings → This
computer → Local exec → Chrome profile**. While disconnected, Desktop
shows how to load the extension and paste the invitation into it within
60 seconds. Choose the allowed sites and confirm the pairing in Desktop.
Closing Desktop ends the connection. Only tabs
created by the extension are available. Changing sites requires pairing
again. Pairing lasts up to 15 minutes; ordinary tab control expires after
60 seconds of inactivity. A tab handed to the person can be returned from
the popup until pairing ends. Stopping control leaves the pages open.

While paired, legacy screen captures, input and JavaScript are paused.
The Dock browser and terminal retain their separate access settings.

### macOS keyboard input

Desktop shows **Accessibility: On** or **Off** and refreshes the status
automatically. If it stays off after granting access in **System Settings →
Privacy & Security → Accessibility**, quit and reopen Desktop. An existing
grant needs no new request.

Process-targeted keyboard input requires Accessibility and defaults to the
background. Browsers are excluded. A foreground fallback needs an explicit
request and a separate Desktop setting that expires on session change or
app exit. A successful event post does not guarantee the app acted on it.

Input to a process is refused when its target is Desktop itself, and the
safety gate requires a verified destination before sending computer input.

## Skyberga on macOS

Skyberga Quick settings sit below the master switch: when Skyberga is off, no
Quick flag takes effect, and when the Quick switch is off its child flags do
not either. The first phase enabled no Quick capability. Phase 2 recognizes a closed set of
local commands, such as scrolling, tabs and opening an app, when the Quick and
instant switches are on; other requests get a local notice. A local practice
window is used only for latency and verification tests.
A Quick setting can block Skyberga Live mode. Local voice pieces exist as tested
logic only and are not connected to the production HUD or microphone yet.
Step and goal verification is tested logic only. A completion notice is shown only
after a confirmed result, and the settings do not offer verification or retry yet.
During a Show me session a Bot can draw screen annotations. The drawing uses
coordinates in the window the person allowed, and it is revoked when that
window or the permission changes.

Skyberga opens from a corner panel. Jev can be offered through a personal key
for the signed-in account. The key is checked in a separate connection test
before it is stored, and cloud decisions are not offered. New profiles start
in Show me; Act and execution modes need an explicit change and approval.

Skyberga is a user-started Mac session associated with the signed-in
conversation. **Show me** offers guidance; **Act** is a separate choice.
Enabling the feature does not start a session or grant permission to act.
Native typing requires a newly observed editable control and a one-use
approval. The overlay describes the proposed change rather than showing
the raw input. Stop for manual intervention and check the target before
resuming. A paused session retains its exclusive reservation.

**Point and Ask** previews the selected area locally. Review the destination
and covered regions, then send the crop, send only the question, or discard.
An unsent crop expires after 60 seconds. The main process uploads an approved
crop from memory using the ordinary attachment flow before sending the
question. It does not create a temporary screenshot file.

**Live** runs alongside the session and requires separate consent for the
chosen provider and media. Consent for Decisions does not enable Live.
The overlay reports actual microphone and screen activity. Muting the
microphone and interrupting speech are distinct actions. Withdrawing consent
or losing the target stops capture, playback and actions. Clients without
the Live bridge retain the earlier panel.

See the [shared contract](../../packages/skyberga/README.md),
[Desktop host guide](../../apps/desktop/electron/main/mexerica/skyberga/README.md)
and [deployment settings](../operations/self-hosting-deployment.md#feature-settings).

## Device apps on Mac

**Device apps → This Mac** appears only when a supported Mac responds and
the server enables the feature. Select a Bot to see its access on this Mac.
Changing the selection does not change grants. System permission, the Bot's
grant and current availability are separate.

For Calendar, Reminders and Notes, write destinations are a shared setting,
not an additional grant for the selected Bot. Only Bots with **View and
create** can write to them. The expanded list explains this distinction.
A shared calendar or list can expose new items to its other participants.

## Box desktops

On a Linux Box every conversation gets a `nuphos-desktop` MCP server
(`local-runtime/desktop-session.mjs`) that claims a display from a pool on its
first tool call, not when the session starts. A Box starts from instabox's
`agent-browser` template and its install adds the newest CLI, which fetches the
newest runtime bundle, so nothing is built by hand.
