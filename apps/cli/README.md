<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Mexerica CLI

`mexerica` is the terminal client for Mexerica agents. It talks to the
same API as the desktop and iOS apps (`POST /agent/chat` and its event stream),
and its layout follows the Codex CLI: it takes over the whole terminal, the
conversation scrolls above a composer pinned to the bottom, and a reply streams
in full rather than in a fixed-height box.

## Install

The Mexerica CLI is not distributed yet. For development, build the CLI from
this checkout and place it in the private Mexerica directory. On macOS or
Linux, run from `apps/cli`:

```sh
cargo build --release --locked
(umask 077; mkdir -p "$HOME/.local/share/mexerica/bin")
install -m 700 target/release/mexerica "$HOME/.local/share/mexerica/bin/mexerica"
ln -f "$HOME/.local/share/mexerica/bin/mexerica" "$HOME/.local/share/mexerica/bin/nuphos"
MEXERICA_CLI="$HOME/.local/share/mexerica/bin/mexerica"
```

The fork's installer uses that private location by default and does not
modify PATH or shell profiles. It installs the CLI as `mexerica` and, under
the command's old name, as `nuphos`, which keeps working for now and says so
on a terminal; the server's join command and services still start `nuphos`.
Do not use the Nuphos installer or put Mexerica's CLI on a shared PATH.
Automatic updates are off.

## Stock machines

For whoever runs a server's stock of cloud computers, not for people's own computers. A machine
enrolls with a one-time code that lasts 10 minutes, keeps its own key, reports its health and
opens no port. While in stock it belongs to no team and runs nothing the server sends. Within a
minute of a team getting it, it joins by itself and starts that team's Agents, as the user
`mexerica-agent`: without administrator rights and without access to the machine's own key. On
OpenCode they may run commands there: each asks in the conversation, unless the person turned on
Full Access, and a destructive one always asks. When more than one person uses the computer, only the
Agents of whoever manages it run commands, and everyone else's Agent works only in its own folder. Linux
itself keeps it there (kernel 6.2 or newer: Ubuntu 24.04 or Debian 13); on Debian 12 those Agents do not
start. The programs belong to root and change only with a new install. On an empty Ubuntu 24.04 or
Debian 12 or 13 x86_64 server, as root, with `install-machine.sh` beside `install.sh`:

```sh
sh install-machine.sh --server URL
```

Running it again with a new code reinstalls the identity, and the earlier one stops being
accepted. A machine a team has used is refused: wipe it first.

## Usage

```sh
"$MEXERICA_CLI"                    # TUI: new agent in the default team
"$MEXERICA_CLI" resume [SESSION]   # TUI on a previous agent, or a picker
```

A new agent opens on a home screen with the shortcuts; typing anything
switches to the agent. `ctrl+\` (`ctrl+4` in terminals without the
kitty keyboard protocol) lists your agents as the desktop's sidebar does (Pinned, Shared, Agents;
`p` pins or unpins, in the same favorites), and
switching away from a reply leaves it running on the server.

It opens in the team used last (the first team the first time) and shows
which one; `/team` in the TUI, `"$MEXERICA_CLI" team NAME` or `--team` switch it.

Over SSH, or on Linux without a display, `"$MEXERICA_CLI" login` shows a code
instead of opening a browser: open the verification address printed by the CLI on any device and
approve it as yourself, or as an agent with its own name in one team. An
agent's messages show as that agent, via you, and it cannot change your
account, tokens, team membership or billing. `"$MEXERICA_CLI" login --device` picks
this flow anywhere; `"$MEXERICA_CLI" login --token -` takes an agent token made with
`"$MEXERICA_CLI" bots NAME --token`, and `NUPHOS_CLI_TOKEN` uses one without saving it. Each device
sign-in and agent token is listed by `"$MEXERICA_CLI" token list` and on your Mexerica server,
and can be revoked on its own. An agent signed in with its own token can
change the name and avatar its messages show, and nothing else, with
`"$MEXERICA_CLI" agent-profile --name NAME --avatar FILE|URL`.

The first run signs in through the browser. If you are not in a team yet,
the CLI asks for a name and creates one. In Mexerica, add a Box or connect
your own computer, then sign in to an existing runtime:

```sh
"$MEXERICA_CLI" team "Acme" --create           # create a team and make it the default
"$MEXERICA_CLI" agents "Claude Code" --login   # sign a Cloud runtime in again
```

Signing in opens the provider's page; paste the code it shows back into the terminal.

Every TUI action is also a command that needs no terminal, for scripts and
other agents. `--json` prints machine-readable output.

```sh
"$MEXERICA_CLI" exec "list the EKS clusters"          # send, print the reply, exit
echo "..." | "$MEXERICA_CLI" exec --session ID        # continue an agent
"$MEXERICA_CLI" exec --approve --agent Codex "..."    # allow commands needing approval
"$MEXERICA_CLI" conversations [QUERY]                 # recent agents / find one by title
"$MEXERICA_CLI" triggers [SESSION]                    # a job's Triggers (or yours) with last and next run
"$MEXERICA_CLI" triggers usage TRIGGER                # what a trigger spent in the last 7 days
"$MEXERICA_CLI" team [NAME] [--create]                # list teams / set the default / create
"$MEXERICA_CLI" agents                                # list runtimes (Claude Code, Codex, …)
"$MEXERICA_CLI" agents NAME --session ID              # move a job to runtime NAME
"$MEXERICA_CLI" agents NAME --default                 # start every new job in the team on NAME
"$MEXERICA_CLI" agents NAME --login                   # sign an existing runtime in
"$MEXERICA_CLI" bots                                  # list your Bots in the team
"$MEXERICA_CLI" bots NAME --create [--avatar A]       # create a Bot; it runs with Full Access
"$MEXERICA_CLI" bots NAME --create --agent RUNTIME    # ... on a chosen runtime
"$MEXERICA_CLI" bots NAME --token                     # read and post in NAME's channels, not on /mcp; stops when NAME is archived
"$MEXERICA_CLI" model                                 # list the runtime's models
"$MEXERICA_CLI" model [VALUE] [--effort E] --session ID
"$MEXERICA_CLI" stop --session ID
"$MEXERICA_CLI" compact --session ID                  # compact the AI's memory; the messages stay
"$MEXERICA_CLI" compact --session ID --new-session    # ... or, with no way to compact it, start a new AI session
"$MEXERICA_CLI" vault enroll [--name N]               # add this device to your end-to-end encrypted vault
"$MEXERICA_CLI" vault devices | approve ID | remove-device ID
echo -n "..." | "$MEXERICA_CLI" vault set NAME        # save an item; the value comes from stdin
"$MEXERICA_CLI" vault get NAME | list | rm NAME
"$MEXERICA_CLI" vault get NAME --computer [--user ID]  # on a computer added from Desktop's "Add to Vault", once approved
"$MEXERICA_CLI" login | logout
"$MEXERICA_CLI" login --device                        # sign in with a code approved on another device
"$MEXERICA_CLI" login --token -                       # an agent token from your Mexerica server, on stdin
"$MEXERICA_CLI" token list | revoke ID                # your device sign-ins and agent tokens
"$MEXERICA_CLI" agent                                 # run this computer's runtimes
"$MEXERICA_CLI" agent --join -                        # join with a one-time token from stdin, then run them
```

`"$MEXERICA_CLI" agent` runs this computer's local runtimes, as the desktop app does: the
Claude Code and Codex you already have installed show up in every team you
belong to while it runs. Only you can start an agent on them, but once
you move an agent onto this computer, anyone in that team can continue
it, and their messages run commands here, as you. It needs Node.js 22 or newer (it fetches Node.js 24 when none is found). Before running the agent, stage a local runtime (OpenAB and the ACP adapters)
and set `NUPHOS_LOCAL_RUNTIME_DIR` as shown below. On macOS it reuses your terminal Claude
login; if none exists, it asks you to sign in to that shared login. Linux and
Windows use a separate Claude sign-in for Mexerica. Codex uses your `codex login`. It
runs as its own computer, so the desktop app on the same computer is unaffected;
`NUPHOS_LOCAL_RUNTIME_DIR` points it at a locally staged runtime instead.

On macOS, the Desktop app and the iPhone can open this Mac's screen as the
desktop of a conversation running here, as they can with the desktop app. The
bundled `mac-screen-host` serves it and holds the permissions itself, not your
terminal or `node`. The first time the screen is opened, macOS asks on this Mac
to allow `mac-screen-host` under **Screen Recording** (to show the screen) and
**Accessibility** (to control it); open it again after allowing. Someone must be
signed in to the Mac's desktop, since a locked Mac or the login window cannot be
shown. `"$MEXERICA_CLI" agent` runs as a LaunchAgent in that desktop, also when started
over SSH while someone is signed in (see below). On a Mac
without a display, approve the two prompts once through the built-in Screen
Sharing.

On Linux, `"$MEXERICA_CLI" agent` runs one desktop for the computer, shared by all of its
conversations, when `Xvnc`, `xfce4-session` and `open-computer-use` are on
`PATH`. Otherwise, on an X11 session with TigerVNC's `x0vncserver` on `PATH`, it
hands this computer's own screen over the same way; Wayland is not supported
yet. On Windows, only the desktop app hands the screen over, not `"$MEXERICA_CLI" agent`.

### On a server

A machine nobody signs in on, such as a VM, a Mac mini or a container, joins
with a one-time token instead of a session. Create one while signed in
(`POST /agent/devices/join-tokens`, valid 15 minutes by default), or on a
self-hosted backend with `nuphos-admin join-token --team <id> --cli-provisioned`
in its container when the machine already has the private Mexerica CLI. On a
clean machine, use **Settings → Computers & AI → Add computer → Your own
computer** in Mexerica Desktop: it installs the CLI over your own SSH, or shows
one command that installs it and joins. From a script or
cloud-init, pass the token on stdin from a file only the runtime's account
can read: `"$MEXERICA_CLI" agent --join - < /run/mexerica-join`.

The token works once. The machine keeps its own credential in
the Mexerica agent data directory (`NUPHOS_AGENT_HOME`
moves it); later runs need neither the token nor a sign-in. The credential
opens only this machine's tunnel. Revoking it
(`DELETE /agent/devices/<deviceId>/credential`) disconnects the machine, and
`"$MEXERICA_CLI" agent` then exits with status 78, as it does for a used or expired
token, until it joins again with a new one.

On Linux with systemd, `"$MEXERICA_CLI" agent` does not stay in the foreground: it
installs the user service `mexerica-agent.service` and starts it, so the runtime starts
again after a crash or a reboot. With `--join` it returns once the machine has
joined. The service runs `"$MEXERICA_CLI" agent` with the `PATH` and `NUPHOS_*`
variables of the shell that installed it, plus any
[model-provider variables](#your-own-model-provider) set there (kept in
`~/.config/mexerica/agent.env`);
run `"$MEXERICA_CLI" agent` again to refresh them. A revoked computer or a refused token
exits with status 78, which the service does not restart. Its log is
`journalctl --user -u mexerica-agent.service -f`; to stop and remove it,
run `systemctl --user disable --now mexerica-agent.service` and remove only
the `mexerica-agent.service` file under your user systemd configuration.
Without linger, user services start at the user's first
sign-in rather than at boot: `"$MEXERICA_CLI" agent` turns linger on when the system
allows it, and otherwise asks you to run `sudo loginctl enable-linger "$USER"`.
Use a dedicated non-root account: anyone who controls that account acts as this
machine in Mexerica, and agents' commands run as it. On Linux without a systemd
user manager (a container), or when a systemd unit runs it directly,
`"$MEXERICA_CLI" agent` runs the runtime in the foreground.

On macOS, `"$MEXERICA_CLI" agent` likewise installs the LaunchAgent `computer.mexerica.agent`
(`~/Library/LaunchAgents/computer.mexerica.agent.plist`) and loads it into your desktop
session, so the runtime keeps running after the terminal closes and starts
again after a crash and whenever you sign in. With `--join` it returns once the
machine has joined. A LaunchAgent starts at sign-in, so for a start at boot turn
on automatic login for that user. Over SSH with nobody signed in to the Mac's
desktop, it is written and starts at the next sign-in. A revoked computer exits
with status 0 under launchd, which restarts only a failed exit. Its log is
`~/Library/Logs/mexerica-agent.log`; `launchctl bootout gui/$(id -u)/computer.mexerica.agent`
stops it. To remove the service, remove only its `computer.mexerica.agent.plist`.
To remove the CLI after stopping its service, remove only
`~/.local/share/mexerica/bin/mexerica` and `~/.local/share/mexerica/bin/nuphos`
(or the private path where you installed it).

### wacli, run by hand

`mexerica wacli install` puts the official
[wacli](https://github.com/openclaw/wacli) 0.31.0 in `~/.mexerica/wacli` on
Linux or macOS, after checking its pinned checksums; `status` shows the
installed version and the command that links your phone, and `uninstall` removes
the program and leaves wacli's session and messages. No sign-in is needed, and
Mexerica connects no Bot to it. Once your phone is linked, though, a Bot that
runs on the same computer can read your messages and send in your name. The
app's Plugins page does the same on a desktop. To update, stop
`wacli sync --follow`, run `mexerica wacli install` again and start sync again.

### Your own model provider

Claude Code, Codex and Antigravity can bill your own provider instead of a
Claude, ChatGPT or Google sign-in: Amazon Bedrock, Google Vertex AI, Microsoft
Foundry, Azure OpenAI, the Gemini API, or any Anthropic-, OpenAI- or
Gemini-compatible gateway. Set the variables each CLI already reads where you
run `"$MEXERICA_CLI" agent`; it passes on only the ones in the list below, and only when
set. The service keeps them with its other
variables (`~/.config/mexerica/agent.env` or the LaunchAgent plist, both readable
only by you), so run `"$MEXERICA_CLI" agent` again from a shell with the new values to
change or remove them. A container or a hand-written unit just sets them in the
environment of `"$MEXERICA_CLI" agent`.

| Agent       | Provider                         | Variables                                                                                                                                                                                       |
| ----------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code | Amazon Bedrock                   | `CLAUDE_CODE_USE_BEDROCK=1`, `AWS_REGION`, and `AWS_BEARER_TOKEN_BEDROCK` or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN` or `AWS_PROFILE` (an instance role needs none) |
| Claude Code | Google Vertex AI                 | `CLAUDE_CODE_USE_VERTEX=1`, `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`, `GOOGLE_APPLICATION_CREDENTIALS`                                                                                  |
| Claude Code | Microsoft Foundry                | `CLAUDE_CODE_USE_FOUNDRY=1`, `ANTHROPIC_FOUNDRY_RESOURCE` or `ANTHROPIC_FOUNDRY_BASE_URL`, `ANTHROPIC_FOUNDRY_API_KEY`                                                                          |
| Claude Code | Gateway or API key               | `ANTHROPIC_BASE_URL`, and `ANTHROPIC_AUTH_TOKEN` (sent as a bearer token) or `ANTHROPIC_API_KEY`                                                                                                |
| Codex       | Azure OpenAI, gateway or API key | `OPENAI_API_KEY`, and `OPENAI_BASE_URL` (for Azure OpenAI `https://<resource>.openai.azure.com/openai/v1`)                                                                                      |
| Antigravity | Google Vertex AI                 | `AGY_ADC_AUTH=1`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, and `GOOGLE_APPLICATION_CREDENTIALS` (else gcloud's `application-default login` file); `GOOGLE_CLOUD_QUOTA_PROJECT`          |
| Antigravity | Gemini API or gateway            | `GEMINI_API_KEY`, and `GOOGLE_GEMINI_BASE_URL` for a gateway serving the Gemini API                                                                                                             |

Claude Code also takes `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`
for the model ids of your provider. Codex sends the model you pick in Mexerica, so
name an Azure OpenAI deployment after the model (`gpt-5.5`). Antigravity offers
its own Gemini models, so a gateway must serve them under the same names. Every
agent on the computer uses the provider, which counts as its sign-in: Mexerica lists the agent
as signed in, shows no plan usage for it, and `"$MEXERICA_CLI" agent` does not ask you to
sign Claude Code in.
On start `"$MEXERICA_CLI" agent` prints which variables it passes, by name; no value is
written to a log or to the runtime's own config. The values reach the agents'
processes, so the commands an agent runs can read them, as they can read a
key in any CLI's own environment. On a shared computer, everyone allowed to
use it already runs commands as its user: anyone you share it with, anyone in a
team who continues an agent moved onto it, and their Bots and Jobs. They can all
read these variables (see [Working on a shared computer](../../docs/shared-computers.md)),
so give the computer a dedicated key, scoped to what its agents need. The desktop app never reads these from your
shell; it has **Custom provider** under each local runtime instead.

`exec` writes the reply to stdout and tool activity to stderr, ending with
the agent id. New agents use the mode last picked in `/full-access`. If you never
picked one, they start in Full Access on a server that checks dangerous commands
(after a one-time notice), and in Auto Mode on an older server. In Full Access
nothing asks for approval except dangerous commands. In Auto Mode,
a command that needs approval is denied unless `--approve` is given; the exit status is 0, 1 on error, or 2 when an approval was denied.

The CLI keeps its own sign-in in `~/.config/mexerica/cli.yaml`
(`NUPHOS_CLI_CONFIG` overrides it), next to the desktop app's `desktop.yaml`.
`"$MEXERICA_CLI" login` starts from the desktop app's sign-in when it has one, and opens
the browser otherwise; `"$MEXERICA_CLI" logout` signs out of the CLI only. The API
endpoint saved on the desktop's sign-in screen (`cli.api-url`) applies here
too. On macOS the token itself is a login-keychain item that only the CLI
reads (service `computer.mexerica.cli.session`; the desktop app keeps its own), so
macOS asks for access just once, when `"$MEXERICA_CLI" login` copies the desktop's
sign-in. On Windows the token is a Credential Manager item and on Linux a
Secret Service item (gnome-keyring, KWallet), under the same service name;
neither asks. A token an older version left in `cli.yaml` moves there on the
next run. A Linux without a Secret Service (a headless server), or a store
that refuses the write (locked, in an SSH session), keeps the token in the
file, readable only by you. `"$MEXERICA_CLI" auth status` shows who is signed in
and where the token is. `NUPHOS_API_URL` and `NUPHOS_TEAM` override the endpoint and the team, and
`NUPHOS_DEBUG_FRAMES=<file>` appends every stream event to a file.

In the composer:

| Key                    | Action                                                                        |
| ---------------------- | ----------------------------------------------------------------------------- |
| `enter`                | send                                                                          |
| `alt+enter` / `ctrl+j` | new line                                                                      |
| `esc`                  | stop the reply, or back to the latest                                         |
| `↑` / `↓`, mouse wheel | scroll the conversation                                                       |
| `pgup` / `pgdn`        | scroll a page                                                                 |
| `ctrl+\`               | agents: switch to another agent                                               |
| `y` / `n`              | answer a command waiting for approval                                         |
| `/model`               | model and reasoning effort                                                    |
| `/compact`             | compact the AI's memory of this agent; the messages stay                      |
| `/full-access`         | approve actions automatically or ask first; new agents start in the last pick |
| `/agents`              | the runtimes this team runs on: choose one, `l` to sign one in                |
| `/team`                | switch team                                                                   |
| `/new`, `/resume`      | start or continue an agent                                                    |
| `/archive`             | archive this agent, start a new one                                           |
| `/logout`, `/quit`     | sign out, exit                                                                |

The wheel scrolls through the terminal's alternate scroll mode, so the mouse is
left alone and selecting text to copy works as usual. Scrolled up, the view
stays put while a reply streams in below it.

Before the first message, `/model` picks from the runtime's own models; the first
message carries the pick, as the desktop's new-agent picker does.

## Local runtime

From the repository root, stage the runtime and point the private CLI at it:

```sh
cd apps/desktop && node local-runtime/prepare.mjs --targets linux-x64 --require
bun build electron/main/local-runtime/cli-host.ts --target=node --format=esm \
  --outfile build/local-runtime/linux-x64/host.mjs
NUPHOS_LOCAL_RUNTIME_DIR="$PWD/build/local-runtime/linux-x64" "$MEXERICA_CLI" agent
```

Do not advertise an installer until the Mexerica installer and release assets
are published and verified together.

## Development

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

### macOS release signing

The CLI release build uses the protected `desktop-release` environment and the
same Developer ID Application certificate and notarization credentials as Desktop.
The pinned `apple-actions/import-codesign-certs` action manages the temporary signing
keychain; the CLI script only signs, verifies, and submits the binary for notarization.
Both macOS architectures are signed with identifier `ai.mexerica.cli`, Team ID
`6T873K59LQ`, hardened runtime, and a secure timestamp before packaging and hashing.
Signing or notarization failure blocks publication. Linux binaries remain unsigned.
Only macOS builds require the environment's release approval; Linux builds do not.

The stable designated requirement lets Keychain recognize signed CLI updates.
An upgrade from an older unsigned CLI can still require a one-time authorization.
To verify a release on macOS, extract its archive and run:

```sh
codesign --verify --strict --verbose=2 ./mexerica
codesign --display --verbose=4 --requirements - ./mexerica
```

Check `Identifier=ai.mexerica.cli`, `TeamIdentifier=6T873K59LQ`, and a Developer ID
Application authority. For the end-to-end upgrade check, sign in with one signed
release, read the session, install a second signed release at the same path with
`mexerica update`, and read the session again. The second read must not prompt for
Keychain authorization. This requires two signed releases and a macOS login session;
a Linux CI run cannot establish that behavior. Raw binaries cannot carry a stapled
notarization ticket; macOS retrieves the ticket online.

### Automatic memory protection

Every computer running local runtimes monitors host memory every five seconds by default
(toggleable in **Computer settings** under **Protect against low memory**):

- **Above 80% host memory**: suspends idle, resumable runtime workers (idle at least 60 seconds)
  across all providers until memory drops or no measurable memory is freed. Active turns,
  permission waits, relays, and running tools remain untouched; suspended conversations resume
  on the next message. The regular one-hour idle timeout still applies.
- **Above 90% host memory**: if memory stays above 90%, stops non-core child and orphaned
  processes spawned by runtimes largest RSS first (verifying PID identity before `SIGTERM` and
  `SIGKILL`, and keeping `openab`, agent cores, adapters, and MCP servers online). If the
  separate **Also stop all Docker containers above 90%** switch is enabled (on by default on
  Nuphos Boxes, off by default on personal computers) and memory stays above 90%, runs
  `docker stop --time 5` on every running Docker container on the computer.
- **Above 95% host memory**: if memory still stays above 95%, sends `SIGTERM` (then `SIGKILL`
  after a 5-second grace) to all `openab` runtimes so they save session state and restart clean
  with exponential backoff.
