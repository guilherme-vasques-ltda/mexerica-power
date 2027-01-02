---
type: client
title: Mexerica CLI
description: The Rust `mexerica` terminal client — full-screen TUI and scriptable commands over POST /agent/chat, sign-in (browser, device code, agent tokens) with keychain storage, Bots, triggers, the end-to-end encrypted vault, and `mexerica agent` which runs a computer's local runtimes as a systemd or launchd service.
tags: [cli, rust, tui, local-runtime, vault]
verified:
  - by: openwiki/0.9.0
    at: 2027-01-02T17:03:45.085Z
sources:
  - id: openwiki-source-83b24dee0a9d9d60cd6e8fc3
    resource: repo://apps/cli/README.md
  - id: openwiki-source-844a005bc163ff3c58387858
    resource: repo://apps/cli/src/api.rs
  - id: openwiki-source-14a09de82abc6323b6a72074
    resource: repo://apps/cli/src/cli.rs
  - id: openwiki-source-baee66008cd0f76c2b37f676
    resource: repo://apps/cli/src/config.rs
  - id: openwiki-source-ba6ddab36397fdf97d2bd39e
    resource: repo://apps/cli/src/main.rs
  - id: openwiki-source-26b252ba7274a55180612aea
    resource: repo://apps/cli/src/mexerica/engine.rs
  - id: openwiki-source-160a462999028916587f64b0
    resource: repo://apps/cli/src/mexerica/vault_approval.rs
  - id: openwiki-source-6d5974d44cd327aedddc49a9
    resource: repo://apps/cli/src/mexerica/vault_restart.rs
  - id: openwiki-source-430b64bffadde9227a0d74f2
    resource: repo://apps/cli/src/mexerica/vault_trust.rs
  - id: openwiki-source-68beb10f941c9e6045d90719
    resource: repo://apps/cli/src/secret.rs
  - id: openwiki-source-d664ae5fbf75f8deec26ef0e
    resource: repo://apps/cli/src/service.rs
  - id: openwiki-source-478436e2b70499e237c5aac9
    resource: repo://apps/cli/src/vault.rs
  - id: openwiki-source-4beca3fbf4fac270ec458672
    resource: repo://brand/local-paths.rs
  - id: openwiki-source-c1f096ce20d76084096af459
    resource: repo://docs/mexerica/engine-vps.md
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Mexerica CLI

`apps/cli` builds the `mexerica` binary (Rust, toolchain pinned in
`rust-toolchain.toml`). It talks to the same API as Desktop and the mobile apps —
`POST /agent/chat` and its event stream (`src/api.rs`) — and keeps response
bodies as untyped JSON, reading only the fields it needs.

## Install and update

The CLI is not distributed yet. For development, build it from `apps/cli` with
`cargo build --release --locked` and install it in `~/.local/share/mexerica/bin`,
as the [CLI guide](../../apps/cli/README.md) describes. `mexerica` and the old
`nuphos` name are both installed there. Automatic updates are off; do not run an
upstream installer.

## Source map

| File                                                | Role                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| `main.rs`, `cli.rs`                                 | argument parsing and command dispatch                             |
| `app.rs`, `render.rs`, `transcript.rs`              | the full-screen TUI and conversation rendering                    |
| `api.rs`                                            | REST calls and the chat event stream                              |
| `login.rs`, `config.rs`, `secret.rs`, `accounts.rs` | sign-in, config file, OS keychain storage, team switching         |
| `agent.rs`, `service.rs`                            | `mexerica agent` (local runtimes) and the systemd/launchd service |
| `bots.rs`, `triggers.rs`, `vault.rs`, `shared.rs`   | Bots, Triggers, the vault, shared helpers                         |

## Interactive and scripted use

`mexerica` opens a TUI modelled on the Codex CLI: the conversation scrolls above a
composer pinned to the bottom, replies stream in full, and switching away from a
reply leaves it running on the server. `mexerica resume` reopens one.

Every TUI action is also a non-interactive command with optional `--json`:
`exec` (send, print the reply, exit; tool activity goes to stderr), `conversations`,
`team`, `agents` (list runtimes, move a task, set the team default, sign a runtime
in), `bots`, `model`, `stop`, `triggers` (and `triggers usage`), `vault`, `token`.
`exec` exits 0, 1 on error, or 2 when an approval was denied; in Auto Mode a
command needing approval is denied unless `--approve` is given.

## Sign-in

- `mexerica login` opens the browser, or starts from the Desktop app's sign-in
  when there is one.
- Over SSH or without a display it uses the **device flow** — a code entered at
  the verification address printed by the client and approved there as yourself or as a named agent (see
  [Authentication](../backend/auth-and-identity.md#device-login-for-terminals)).
- `mexerica bots NAME --token` creates an agent token for the named Bot.
  `mexerica login --token -` accepts it on standard input; `MEXERICA_CLI_TOKEN` uses
  one without saving it. `mexerica token list | revoke` manages them.

The CLI's sign-in file is `~/.config/mexerica/cli.yaml` (`NUPHOS_CLI_CONFIG`
overrides it), next to Desktop's `desktop.yaml`; each signs in and out on its
own. The token itself lives in the OS secret store under service
`computer.mexerica.cli.session` — the macOS login keychain, Windows Credential Manager or
Linux Secret Service — and falls back to the file (readable only by the user)
when no store is usable. The API endpoint saved on Desktop's sign-in screen
(`cli.api-url`) applies to the CLI too; see
[Desktop endpoint selection](../desktop/api-endpoint-and-sign-in.md).

## `mexerica agent`: running local runtimes

`mexerica agent` makes the computer a Mexerica device, as Desktop's local agent does
(see [Devices and runtimes](../backend/devices-and-runtimes.md)):

- Stage OpenAB and its adapters first and set `NUPHOS_LOCAL_RUNTIME_DIR` as
  described in the [CLI guide](../../apps/cli/README.md). Node.js 22+ is required.
  A computer is advertised only when the gateway is available. Check computer
  grants separately from membership of a shared conversation.
- **Servers join with a one-time token**: use `mexerica agent --join -` with
  standard input. Revoking the device credential disconnects that computer.
- **As a service** (`src/service.rs`): on Linux with systemd it installs and starts
  the user service `mexerica-agent` (enabling linger when allowed), persisting the
  installing shell's `PATH`, `NUPHOS_*` and model-provider variables in
  `~/.config/mexerica/agent.env`; on macOS it installs the LaunchAgent
  `computer.mexerica.agent`. Without a service manager (a container) it runs in the
  foreground.
- **Own model provider**: an allow-listed set of variables (Bedrock, Vertex AI,
  Foundry, Anthropic/OpenAI-compatible gateways) is passed through to the agents;
  only their names are logged. Because agents' commands can read them, the README
  recommends a dedicated, narrowly scoped key on shared computers.
- **Screen sharing**: on macOS the bundled `mac-screen-host` serves the screen
  (holding Screen Recording and Accessibility itself); on Linux a shared Xvnc
  desktop or the X11 screen via `x0vncserver` is used when available.

## Private Linux engine host

The optional `mexerica-engine` build feature is off by default. The CLI
can describe a reported installation, but the Bot editor binds it. For
a private Linux host, use the same account for joining and running the
service. It needs Node.js 22 or later, glibc 2.36 or later and an unlocked
Secret Service, including after restart. A file-backed store is not supported.
In Desktop, add the computer and verify its fingerprint in Vault before approving
it, then share a Vault item named `mexerica-engine` only with that computer. Follow the [Linux guide](../../docs/mexerica/engine-vps.md)
for enrollment, rotation and recovery.

## Vault

`mexerica vault restart` starts a **new, empty** Vault on a compatible
server. The default method is password; `--method` also supports Google,
Apple and OIDC sign-in. Follow the [restart contract](../backend/data-model-and-persistence.md#starting-the-vault-again)
if the response is interrupted. This does not decrypt an earlier Vault.

The CLI supports the [device proof handshake](../backend/data-model-and-persistence.md#device-confirmation)
on compatible servers. Removal feedback distinguishes the removed device's
session ending from a session that still needs separate sign-out. It does
not imply that the account signed out everywhere.

The CLI's tests open an item that Desktop wrapped, using fixed test vectors
(`opens_what_desktop_wrapped_and_sealed` in `src/vault.rs`).

Use `mexerica vault confirm <device>` after comparing the fingerprint of
an enrolled device. The CLI derives this computer's code from its own key.
Confirmation is local, not a blanket approval on every device. See
[device confirmation](../backend/data-model-and-persistence.md#device-confirmation).
The CLI forgets a removed device after a complete list no longer includes
it. A known key appearing under a new device ID is not automatically trusted.

`mexerica vault` manages the end-to-end encrypted vault: `enroll` this device,
`devices`, `approve`, `remove-device`, `set` (value from stdin), `get`, `list`,
`rm`, and `get --computer` for a computer added from Desktop. Keys never leave
devices; see [Data model](../backend/data-model-and-persistence.md#the-mexerica-vault).
