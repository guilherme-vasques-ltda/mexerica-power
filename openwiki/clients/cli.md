---
type: client
title: Nuphos CLI
description: The Rust `nuphos` terminal client — full-screen TUI and scriptable commands over POST /agent/chat, sign-in (browser, device code, agent tokens) with keychain storage, Bots, triggers, the end-to-end encrypted vault, and `nuphos agent` which runs a computer's local runtimes as a systemd or launchd service.
tags: [cli, rust, tui, local-runtime, vault]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-01T18:49:58.420Z
sources:
  - id: openwiki-source-83b24dee0a9d9d60cd6e8fc3
    resource: repo://apps/cli/README.md
  - id: openwiki-source-844a005bc163ff3c58387858
    resource: repo://apps/cli/src/api.rs
  - id: openwiki-source-baee66008cd0f76c2b37f676
    resource: repo://apps/cli/src/config.rs
  - id: openwiki-source-d664ae5fbf75f8deec26ef0e
    resource: repo://apps/cli/src/service.rs
  - id: openwiki-source-03e89f873b5a23d0d6d95e59
    resource: repo://apps/cli/src/update.rs
generated: { by: "unspecified", at: "2026-12-01T18:49:58.420Z" }
---

# Nuphos CLI

`apps/cli` builds the `nuphos` binary (Rust, toolchain pinned in
`rust-toolchain.toml`). It talks to the same API as Desktop and the mobile apps —
`POST /agent/chat` and its event stream (`src/api.rs`) — and keeps response
bodies as untyped JSON, reading only the fields it needs.

## Install and update

`curl -fsSL https://nuphos.ai/install | sh` runs `apps/cli/install.sh` from a
release tag: it installs the newest macOS or Linux (x86_64/arm64) build into
`~/.local/bin` after checking its SHA-256 and adds that directory to the login
shell's `PATH` once (`NUPHOS_NO_MODIFY_PATH`, `NUPHOS_VERSION` and
`NUPHOS_INSTALL_DIR` adjust it). The TUI checks for a newer release on start, and
`nuphos update` (`src/update.rs`) reinstalls by running the install script **from
that release's tag**, so what runs is what shipped with it. `install.test.sh` and
`tests/update_backend.rs` cover these paths.

## Source map

| File                                                | Role                                                            |
| --------------------------------------------------- | --------------------------------------------------------------- |
| `main.rs`, `cli.rs`                                 | argument parsing and command dispatch                           |
| `app.rs`, `render.rs`, `transcript.rs`              | the full-screen TUI and conversation rendering                  |
| `api.rs`                                            | REST calls and the chat event stream                            |
| `login.rs`, `config.rs`, `secret.rs`, `accounts.rs` | sign-in, config file, OS keychain storage, team switching       |
| `agent.rs`, `service.rs`                            | `nuphos agent` (local runtimes) and the systemd/launchd service |
| `bots.rs`, `triggers.rs`, `vault.rs`, `shared.rs`   | Bots, Triggers, the vault, shared helpers                       |

## Interactive and scripted use

`nuphos` opens a TUI modelled on the Codex CLI: the conversation scrolls above a
composer pinned to the bottom, replies stream in full, and switching away from a
reply leaves it running on the server. `nuphos resume` reopens one.

Every TUI action is also a non-interactive command with optional `--json`:
`exec` (send, print the reply, exit; tool activity goes to stderr), `conversations`,
`team`, `agents` (list runtimes, move a task, set the team default, sign a runtime
in), `bots`, `model`, `stop`, `triggers` (and `triggers usage`), `vault`, `token`.
`exec` exits 0, 1 on error, or 2 when an approval was denied; in Auto Mode a
command needing approval is denied unless `--approve` is given.

## Sign-in

- `nuphos login` opens the browser, or starts from the Desktop app's sign-in
  when there is one.
- Over SSH or without a display it uses the **device flow** — a code entered at
  nuphos.ai/device and approved there as yourself or as a named agent (see
  [Authentication](../backend/auth-and-identity.md#device-login-for-terminals)).
- `nuphos login --token -` takes an agent token on stdin; `NUPHOS_CLI_TOKEN` uses
  one without saving it. `nuphos token list | revoke` manages them.

The CLI's sign-in file is `~/.config/nuphos/cli.yaml` (`NUPHOS_CLI_CONFIG`
overrides it), next to Desktop's `desktop.yaml`; each signs in and out on its
own. The token itself lives in the OS secret store under service
`ai.nuphos.cli.session` — the macOS login keychain, Windows Credential Manager or
Linux Secret Service — and falls back to the file (readable only by the user)
when no store is usable. The API endpoint saved on Desktop's sign-in screen
(`cli.api-url`) applies to the CLI too; see
[Desktop endpoint selection](../desktop/api-endpoint-and-sign-in.md).

## `nuphos agent`: running local runtimes

`nuphos agent` makes the computer a Nuphos device, as Desktop's local agent does
(see [Devices and runtimes](../backend/devices-and-runtimes.md)):

- It needs Node.js 22+ and downloads the runtime for its release (OpenAB and the
  ACP adapters) into `~/.local/share/nuphos/runtime`
  (`NUPHOS_LOCAL_RUNTIME_DIR` points at a locally staged one). The bundle is the
  same one Desktop ships; see [Desktop local runtime](../desktop/local-runtime.md).
- The installed Claude Code and Codex appear in every team the user belongs to.
  Only the owner can start an agent there, but once a conversation is moved onto
  the computer, anyone in that team can continue it — and their messages run
  commands as the computer's user.
- **Servers join with a one-time token**: `install.sh --join <token>` or
  `nuphos agent --join -` (token on stdin). The machine keeps its own device
  credential in `~/.local/share/nuphos/agent/device-credential.json`; revoking it
  disconnects the machine, and `nuphos agent` exits with status 78 (as for a used
  or expired token).
- **As a service** (`src/service.rs`): on Linux with systemd it installs and starts
  the user service `nuphos-agent` (enabling linger when allowed), persisting the
  installing shell's `PATH`, `NUPHOS_*` and model-provider variables in
  `~/.config/nuphos/agent.env`; on macOS it installs the LaunchAgent
  `ai.nuphos.agent`. Without a service manager (a container) it runs in the
  foreground. `nuphos update` restarts the service on the new version.
- **Own model provider**: an allow-listed set of variables (Bedrock, Vertex AI,
  Foundry, Anthropic/OpenAI-compatible gateways) is passed through to the agents;
  only their names are logged. Because agents' commands can read them, the README
  recommends a dedicated, narrowly scoped key on shared computers.
- **Screen sharing**: on macOS the bundled `mac-screen-host` serves the screen
  (holding Screen Recording and Accessibility itself); on Linux a shared Xvnc
  desktop or the X11 screen via `x0vncserver` is used when available.

## Vault

`nuphos vault` manages the end-to-end encrypted vault: `enroll` this device,
`devices`, `approve`, `remove-device`, `set` (value from stdin), `get`, `list`,
`rm`, and `get --computer` for a computer added from Desktop. Keys never leave
devices; see [Data model](../backend/data-model-and-persistence.md#the-nuphos-vault).
