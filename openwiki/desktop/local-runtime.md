---
type: subsystem
title: Desktop local runtime
description: The agent runtime Mexerica Desktop (and the CLI) runs on a person's own computer — how prepare.mjs stages OpenAB and patched ACP adapters per platform, which runtime-image files are shared, how the main process runs OpenAB on loopback and holds the reverse tunnel, local exec/browser/Computer Use tools, credential refresh, skills sync and Box desktops.
tags: [desktop, local-runtime, openab, tunnel, computer-use]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T04:57:58.589Z
sources:
  - id: openwiki-source-e4d43c1ed4057fb5a84a92a3
    resource: repo://apps/backend/src/mexerica/computer-use/cua-guard.test.ts
  - id: openwiki-source-86532929405859c57d97507a
    resource: repo://apps/backend/src/mexerica/engine/choice.ts
  - id: openwiki-source-b215886f407eca9a35f4591a
    resource: repo://apps/backend/src/mexerica/engine/switch.test.ts
  - id: openwiki-source-be6d32ab9375976cfc5e9b85
    resource: repo://apps/desktop/chrome-extension/agent-tabs.ts
  - id: openwiki-source-adf43c63b2f4630c547ee52b
    resource: repo://apps/desktop/electron/main/local-runtime/browser-tabs.test.ts
  - id: openwiki-source-187ca8591d4a8d00f0f0f3d4
    resource: repo://apps/desktop/electron/main/local-runtime/browser-tabs.ts
  - id: openwiki-source-990dceff99433b90540530de
    resource: repo://apps/desktop/electron/main/local-runtime/cua-host.ts
  - id: openwiki-source-578e2ba315b96af1793f9fd1
    resource: repo://apps/desktop/electron/main/local-runtime/device-credential.ts
  - id: openwiki-source-4efaca6e8acf99676036fdaf
    resource: repo://apps/desktop/electron/main/local-runtime/mac-pid-input.ts
  - id: openwiki-source-73906fac8b6515cd5c734008
    resource: repo://apps/desktop/electron/main/local-runtime/shell-guard.ts
  - id: openwiki-source-100c177aac075b38fe5e8795
    resource: repo://apps/desktop/electron/main/local-runtime/tunnel-client.ts
  - id: openwiki-source-0cdd539e991332d1295dab07
    resource: repo://apps/desktop/electron/main/local-runtime/tunnel-idle.ts
  - id: openwiki-source-8a08c50996a82a2bffff8b4a
    resource: repo://apps/desktop/electron/main/local-runtime/windows-input.ts
  - id: openwiki-source-b0634621a16e113b63f88a27
    resource: repo://apps/desktop/electron/main/mexerica/chrome-agent/controller.ts
  - id: openwiki-source-ee5e0e0499d48272e308e7fd
    resource: repo://apps/desktop/electron/main/mexerica/chrome-agent/pairing.ts
  - id: openwiki-source-f50ed6a7dfd6b6cf6c907574
    resource: repo://apps/desktop/electron/main/mexerica/chrome-agent/sessions.ts
  - id: openwiki-source-9b6295e4c1fd987b58e95525
    resource: repo://apps/desktop/electron/main/mexerica/engine/catalog-models.ts
  - id: openwiki-source-57b24f240ebee2704e7c9d88
    resource: repo://apps/desktop/electron/main/mexerica/engine/platform.ts
  - id: openwiki-source-9d3de6dbe5339da9b562549e
    resource: repo://apps/desktop/electron/mexerica/cua-policy.ts
  - id: openwiki-source-c30541910350ccd3eef2c82b
    resource: repo://apps/desktop/electron/mexerica/own-desktop.ts
  - id: openwiki-source-ca1ec6f5a8d733eb85bf1e71
    resource: repo://apps/desktop/local-runtime/bundle-stamp.mjs
  - id: openwiki-source-11872f620626bbd83d241926
    resource: repo://apps/desktop/local-runtime/desktop-session.mjs
  - id: openwiki-source-c22740e303d3810ecef5ed9c
    resource: repo://apps/desktop/local-runtime/mac-screen-host.swift
  - id: openwiki-source-d27618a5d9a03a99152b3e44
    resource: repo://apps/desktop/local-runtime/prepare.mjs
  - id: openwiki-source-e0630785f01ee1df340a94fc
    resource: repo://apps/desktop/local-runtime/skills-sync.mjs
  - id: openwiki-source-1f59d29aa834d153039a2f65
    resource: repo://apps/desktop/src/lib/desktopConnection.test.ts
  - id: openwiki-source-f4aadf491fa1816ee2cf8526
    resource: repo://apps/desktop/src/mexerica/ai-for-bots/AutoUpdatesRow.tsx
  - id: openwiki-source-2418f8d01d4c52268aae2415
    resource: repo://apps/desktop/src/mexerica/connect-ai/ConnectAiSection.tsx
  - id: openwiki-source-c19c035a425c0b21e0ce36e5
    resource: repo://apps/desktop/src/mexerica/connect-ai/ConnectionList.tsx
  - id: openwiki-source-e80d3a0991ed10049e3fed6a
    resource: repo://apps/desktop/src/mexerica/connect-ai/ManagedWithoutEngine.test.tsx
  - id: openwiki-source-ed4e3770b76cf15edad387ce
    resource: repo://apps/desktop/src/mexerica/device-apps/app-rows.ts
  - id: openwiki-source-c888a0f548f15dffadeb3c75
    resource: repo://apps/desktop/src/mexerica/device-apps/destinations.ts
  - id: openwiki-source-e49de00eba8f3750ea994254
    resource: repo://apps/desktop/src/mexerica/device-apps/DeviceAppsPage.tsx
  - id: openwiki-source-903e885ebb11d31eed81f3a4
    resource: repo://apps/desktop/src/mexerica/device-apps/model.test.ts
  - id: openwiki-source-53b09a41d0cf021b174c31a6
    resource: repo://apps/desktop/src/mexerica/engine/newBot.ts
  - id: openwiki-source-e0004e1ba315759ff20e35c0
    resource: repo://apps/desktop/src/views/settings/NativeControlSection.tsx
  - id: openwiki-source-d7b3d0b9d9ef33dadf33d055
    resource: repo://apps/desktop/src/views/useLiveDesktop.ts
  - id: openwiki-source-3968c206b4277283e562dcab
    resource: repo://packages/skyberga/src/actions.ts
  - id: openwiki-source-e9c02df92fa92ca9e1297f8b
    resource: repo://packages/skyberga/src/session.ts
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
  `--require`, a target that cannot get an OpenAB binary is staged without one
  and the app reports the local runtime as unavailable in that build.
- **Adapters** are the runtime image's ACP adapters, patched exactly as the
  image patches them (`adapter-patches.mjs`).
- The macOS and Windows bundles also ship a pinned Cua Driver for Computer Use.

`bundle-stamp.mjs` lists `RUNTIME_SOURCES` — the authoritative set of files from
`apps/runtime/image/` the local runtime reuses (runtime defaults, login
programs, `acp-shim.mjs`, the MCP HTTP bridge, `runtime-guard.sh`,
`session-home.mjs`, reply-image helpers, …). The stamp digests these and the
OpenAB tree, so a changed source produces a new bundle. Check the staged bundle
for missing files, `runtime-guard.sh` and the inlined session-home helpers when
changing shared sources (see
[Runtime image](../runtime/runtime-image.md#shared-with-the-desktop-local-runtime)).

## Embedded engine

Mexerica Engine is enabled by default in Desktop builds, not an update to an
installed CLI. Desktop runs a verified JavaScript module with its bundled
Electron. The module and notices have separate integrity checks. A missing or
modified module makes the engine unavailable. External CLI updates, profiles and
sign-out are independent. Do not put the embedded directory on `PATH`.

Registration requires a signed-in session and a compatible
[backend](../operations/self-hosting-deployment.md#embedded-engine-availability).
A new local [Bot](../backend/bots.md#choosing-an-engine) prefers a ready
embedded profile unless the user explicitly chose another runtime. Existing Bots
are not migrated automatically.

See the [packaging guide](../../docs/mexerica/engine-desktop.md) for macOS,
Windows and Linux on x64 and ARM64. x64 requires AVX2; Linux requires glibc 2.36
or later, not musl. The private Linux host uses Node instead of Electron and has
[separate requirements](../clients/cli.md#private-linux-engine-host).

### Connecting an AI

**Settings → AI for Bots** combines the former **Connect your AI** and
**Engines** screens. The embedded connection flow creates embedded profiles
only. If the server does not offer the engine, Desktop explains why the
connection is unavailable. Separately configured programs remain selectable.

AI for Bots keeps the automatic updates switch. Programs in Homebrew's folder
are named there, and Mexerica does not update them.

### Several direct connections

Each direct provider can have several numbered connections. An existing direct
profile appears as connection 1 with its stored credentials and runtime ID
unchanged. Renaming changes only the label. Rotating a key keeps the profile and
model. Adding or deleting a connection creates or removes a separate profile.
Mexerica AI stays a single managed connection.

Each connection keeps its own list of visible models. The owner can search the
provider's models and choose which ones appear for that connection, without
changing the other connections of the same provider.

When the server advertises profile switching, the owner can move an idle Bot
between direct profiles on the same computer without moving its conversation
history. Virtual machines and shared installations are not eligible.

## Running it

A remote desktop attempt that never shows a picture counts as failed, and the
backend's refusal status decides whether retrying can help. A desktop that never
answers is tried again a few times, then the view stops and offers to try again.
When a Bot uses the browser while answering a chat, its tab appears in that
chat's dock. On Windows, only the newest pointer position waits while one is
being sent, and a waiting one is dropped before a click.

`electron/main/local-runtime/` (about 100 modules) runs the bundle inside the
main process:

- **OpenAB on loopback** (`openab-process.ts`, `openab-start.ts`): agent runtime
  listeners stay on `127.0.0.1`; nothing is exposed to the network.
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
  backend (see
  [Memory, skills and instructions](../backend/memory-and-skills.md#delivering-skills-to-a-runtime)).
- **Sleep prevention**: optionally keeps a Mac awake while local tasks run.

## Local tools

The backend's Mexerica tool surface includes tools that act on the device (see
[ACP bridge](../backend/acp-runtime-bridge.md#mexerica-tools-exposed-to-the-agent)),
relayed by Desktop over the tunnel:

- **`local_exec`** runs commands on the computer; it is gated to the owner's own
  conversations on a selected device with local exec allowed.
- **`local_browser`** lists the workspace's own browser tabs, opens and
  navigates pages, runs JavaScript and takes screenshots through each tab's
  `webContents` (`browser-tabs.ts`); it is gated like `local_exec` and opens no
  debugging port.
- **`local_cua`** drives a Mac or Windows computer. With `tool`, it runs one
  tool of the bundled Cua Driver; on macOS Desktop runs it embedded so it uses
  Mexerica's own Screen Recording and Accessibility grants. With `code`, it runs
  the OpenAI App's `cua_repl` through the App's own `codex`. Approval prompts
  appear as the conversation's approval card, and an app allowed once stays
  allowed for that conversation. Local Codex also gets `cua_repl` directly when
  the App's Computer Use manifest is installed.
- **Screens**: `mac-screen.ts`, `windows-screen.ts` and `vnc-stream.ts` let
  Desktop and the mobile apps open the computer's screen as a conversation's
  desktop.

The macOS screen host ends an encoder session on a separate teardown queue, once
its frames are out, so a viewer that leaves mid-frame cannot free memory the
encoder still uses.

### Computer Use permissions

Observation permits reading an ordinary app, not clicking, typing or dragging.
Control requires permission on the computer or an owner approval. Password,
keychain and system sign-in apps remain unavailable even in control mode. An
optional app list restricts targets further and requires a computer that can
enforce the list. See
[deployment settings](../operations/self-hosting-deployment.md#feature-settings).

### Chrome profile

This section covers the extension bundled with Desktop. For the independent chat
client in `apps/extension`, see
[Chrome side panel](../architecture/system-overview.md#chrome-side-panel).

The optional [Chrome extension](../../apps/desktop/chrome-extension/README.md)
uses the selected profile's existing sign-in. Choose **Settings → This computer
→ Local exec → Chrome profile**. While disconnected, Desktop shows how to load
the extension and paste the invitation into it within 60 seconds. Choose the
allowed sites and confirm the pairing in Desktop. Closing Desktop ends the
connection. An agent controls only the tabs it opened. Changing sites requires
pairing again. Pairing lasts up to 15 minutes; ordinary tab control expires
after 60 seconds of inactivity. A tab handed to the person can be returned from
the popup until pairing ends. Stopping control leaves the pages open.

While paired, legacy screen captures, input and JavaScript are paused. The Dock
browser and terminal retain their separate access settings.

### macOS keyboard input

Desktop shows **Accessibility: On** or **Off** and refreshes the status
automatically. If it stays off after granting access in **System Settings →
Privacy & Security → Accessibility**, quit and reopen Desktop. An existing grant
needs no new request.

Process-targeted keyboard input requires Accessibility and defaults to the
background. Browsers are excluded unless the owner's browser setting allows
them. A foreground fallback runs only when the request allows it and the person
has turned it on in Desktop, which a closed connection resets. A successful
event post does not guarantee the app acted on it.

Input to a process is refused when its target is Desktop itself.

## Skyberga on macOS

Skyberga, the on-screen assistant, runs in the same main process and uses its
own helpers in `apps/desktop/local-runtime/`. A person starts each session. In
**Show me** it guides and draws; **Act** lets it work on the screen. An area the
person points at is previewed before it is sent, and the preview expires after
60 seconds.

The session, its pause, the questions it asks and where its data lives are
described in [Skyberga](../features/skyberga.md).

## Device apps on Mac

**Device apps → This Mac** appears only when a supported Mac responds and the
server enables the feature. Select a Bot to see its access on this Mac. Changing
the selection does not change grants. System permission, the Bot's grant and
current availability are separate.

For Calendar, Reminders and Notes, write destinations are a shared setting, not
an additional grant for the selected Bot. Only Bots with **View and create** can
write to them. The expanded list explains this distinction. A shared calendar or
list can expose new items to its other participants.

## Box desktops

On a Linux Box every conversation gets a desktop MCP server
(`local-runtime/desktop-session.mjs`). All of them share the Box's one desktop,
which the first tool call brings up if it is not running yet, not when a session
starts. A Box starts from instabox's `agent-browser` template and its install
adds the newest CLI, which fetches the newest runtime bundle, so nothing is
built by hand.
