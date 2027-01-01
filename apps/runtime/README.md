<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Mexerica Runtime

The container image that runs a coding agent for Mexerica.

A Mexerica runtime is a long-lived container with one coding agent inside it —
**Claude Code**, **Codex**, **Grok Build** or **Google Antigravity** — reachable over the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP). The Mexerica
backend does not run the agent itself; it opens an ACP session against a
runtime and streams the conversation through it. This repository builds the
image those runtimes run.

Mexerica publishes the images to `ghcr.io/guilherme-vasques-ltda/mexerica-runtime`,
built outside GitHub Actions as [`mexerica/README.md`](mexerica/README.md) describes.
The build and release sections further down describe the inherited workflow, which is
turned off in this repository.

## Shared with the desktop local runtime

Most of [`image/`](image) is not specific to the container. The local runtime
that the desktop app and the CLI run on a person's computer or a Box ships the
same adapters, patches and helpers in its bundle, and some desktop code imports
them directly. Removing the managed runtime must keep these files.

- **Shared:** every file in `RUNTIME_SOURCES` in
  [`apps/desktop/local-runtime/bundle-stamp.mjs`](../desktop/local-runtime/bundle-stamp.mjs),
  which is the authoritative list. It covers `runtime-guard.sh`,
  `session-home.mjs`, the `claude-agent-acp/` and `codex-acp/` patches
  (including `codex-acp/session-config.mjs`), the ACP shim and its modules,
  the MCP bridge, and the sign-in and job programs. `antigravity-status.mjs`
  and `antigravity-status.d.mts` are shared too, because the desktop app and
  the backend import them.
- **Managed only:** `Dockerfile`, `openab-config.*.toml`, `runtime-start.sh`,
  `seed-codex-auth.sh`, `sync-skills.sh`, `hermes-login.mjs`,
  `antigravity-status-cli.mjs` and `tools/`.

CI runs the desktop jobs on every change under `image/`. Those jobs fail if a
file in `RUNTIME_SOURCES` is missing. They also fail if a staged bundle lacks
`runtime-guard.sh`, or an adapter lacks the inlined `session-home.mjs` (and,
for Codex, `session-config.mjs`).

For local Desktop deep-link tests, set `ATLAS_REGISTER_NUPHOS_PROTOCOL=1` to
register the development executable as the `nuphos://` protocol handler.

Desktop, and the `mexerica agent` host, which runs the same probe, refuse a computer's own
Claude Code older than 2.1.326: older releases cannot read MCP servers over stdin, which is
how the Claude Agent SDK sends them. The adapter keeps its `mcpServersDelivery: 'argv'`
fallback for a version that cannot be read or is a prerelease, and for runtime images whose
operator sets `CLAUDE_CODE_EXECUTABLE`. Below the minimum, the probe keeps the CLI's version
so Desktop and the backend still offer its update.

In that fallback, `--mcp-config` receives only a temporary file path. External server
settings, including headers and environment variables, go into a separate file for
each start (mode `0600` on POSIX). SDK servers stay in the adapter. The adapter removes
the file after initialization or a failed start. A forced process exit may leave a
file behind. Use a private temporary directory for the service account, especially
on Windows where access depends on the directory ACL.

## What is in the image

Three things, in layers:

1. **The OpenAB gateway.** [`openab`](openab), vendored from
   [openabdev/openab](https://github.com/openabdev/openab), is the process that owns the container: it accepts ACP over the network,
   supervises the agent, and keeps sessions alive across agent restarts. A
   short start script prepares the container and then becomes openab.
2. **The agent CLI and its ACP adapter.** For `claude-code`, that is
   `@agentclientprotocol/claude-agent-acp` with the Claude Code CLI that ships
   inside the Claude Agent SDK; for `codex`, `@openai/codex` with
   `@agentclientprotocol/codex-acp`. The adapter translates ACP into whatever
   the CLI actually speaks. Each image carries exactly one copy of each.
   Grok Build (`grok agent stdio`) and Antigravity (`agy acp --process-per-session`) speak ACP themselves, so they take no adapter; `acp-shim.mjs` sits in
   front of them instead (see below). Both are proprietary and are not in the
   image: the pinned build installs on first use, and the container starts that
   install in the background as it boots.
   OpenCode (`opencode acp`) is open source and also speaks ACP; it runs behind
   the same shim and installs the same way. It answers on OpenCode Zen's free
   models without a sign-in, and signs in to any provider OpenCode supports, by
   any method it offers for it (API key, device page or browser sign-in).
   Amazon Bedrock takes a Bedrock API key or AWS access keys plus a region,
   which the sign-in keeps in OpenCode's own config rather than in environment
   variables every shell command would inherit.
   Hermes Agent (`hermes acp`, by Nous Research) is open source, speaks ACP and
   runs behind the same shim. It is a Python project, so its image installs the
   pinned release from source with its own lockfile. It signs in to any provider
   `hermes auth add` supports, including a Claude subscription, which needs a
   Claude Max plan with extra usage turned on. Hermes runs every session's tools
   in a background process per Hermes home, keeping the environment of the
   process that started it, so each conversation, and each teammate acting in
   one, gets a Hermes profile of its own (`~/.hermes/profiles/<sha256>`). Its
   background process therefore only holds that conversation's token and
   connector credentials, and exits 30 seconds after the conversation's agent
   stops. Profiles share the login in `~/.hermes`. Hermes's own long-term memory
   is off; Mexerica memory is the only one.
   DeepSeek Harness (`dsh --profile acp`) is open source and speaks ACP too, and
   runs behind the same shim. It needs Node 24.22.3 or newer (or 26.13.1 or newer),
   which the image's Node 26 meets, so the `dsh` image installs the pinned npm
   release at build time and runs it on that same Node. It signs in with a DeepSeek API key or a DeepSeek
   account. DSH has no `session/load`, so the shim turns OpenAB's load into a
   `session/resume`, which restores the session without replaying it.
3. **The Mexerica toolset layer**, built from [`image/`](image) in this
   repository: a set of patches to the adapters, a handful of helper programs,
   and the command-line tools an agent is expected to be able to reach for.

### The toolset layer

The adapters are patched at build time rather than forked. Each patch pins the
SHA-256 of the upstream bundle it edits, so an adapter upgrade fails the build
until someone re-reviews the patch.

| Path in the image                           | What it does                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/opt/nuphos-claude-agent-acp`              | Claude adapter (0.74.0, Agent SDK 0.3.347), patched to publish session state and to bridge HTTP MCP servers                                                                                                                                                                                                                                                        |
| `/opt/nuphos-codex-acp`                     | Codex adapter (1.1.4, Codex CLI 0.177.4), patched for per-session instructions and environment, MCP bridging, and steering an active turn                                                                                                                                                                                                                          |
| `/usr/local/bin/nuphos-runtime-start`       | The entrypoint: checks a password set in the environment and derives the operator key from it, points openab's console at a password file from an earlier version, lays out `/workspace` the way a provisioned pod does, then becomes openab                                                                                                                       |
| `/etc/openab/config.toml`                   | The gateway config openab reads, so the container starts with nothing mounted; a mount at this path replaces it                                                                                                                                                                                                                                                    |
| `/opt/runtime-defaults.mjs`                 | Applies a model, reasoning effort and fast-mode default to a new session                                                                                                                                                                                                                                                                                           |
| `/opt/nuphos-runtime/mcp-http-bridge.mjs`   | Relays a stdio MCP server to a bearer-authenticated HTTP endpoint, re-reading the token per request                                                                                                                                                                                                                                                                |
| `/opt/nuphos-runtime/runtime-guard.sh`      | Sourced via `BASH_ENV`; refreshes per-turn credentials into the shell environment                                                                                                                                                                                                                                                                                  |
| `/opt/nuphos-runtime/panel-job.mjs`         | The `panel` job OpenAB runs for `_openab/runtime/job`: writes the panel runner, script and params into a fresh directory and runs `node runner.mjs <dir>`, passing stdout and the exit code through                                                                                                                                                                |
| `/opt/nuphos-runtime/codex-login.mjs`       | Drives Codex's device-code login in an isolated `CODEX_HOME`                                                                                                                                                                                                                                                                                                       |
| `/opt/acp-shim.mjs`                         | The Mexerica layer for Grok Build, Antigravity, OpenCode, Hermes Agent and DeepSeek Harness: respawns the agent with the conversation's environment and CLI home, syncs skills, applies runtime defaults, bridges MCP credentials, and hands over Mexerica's instructions (Grok's `_meta.rules`; otherwise ahead of the first prompt after each session is opened) |
| `/opt/nuphos-runtime/grok-login.mjs`        | Drives `grok login --device-auth` and reports the xAI device code                                                                                                                                                                                                                                                                                                  |
| `/opt/nuphos-runtime/opencode-login.mjs`    | Drives OpenCode's own server through every sign-in it offers: reports the provider, method and field choices, then an API key prompt or the provider's page, and passes back what the user picks, types or pastes                                                                                                                                                  |
| `/opt/nuphos-runtime/hermes-login.mjs`      | Drives `hermes auth add` for the provider and method the user picks: an API key on stdin, a device page and its code, or a page whose code is pasted back. Then makes that provider and its model Hermes's default                                                                                                                                                 |
| `/opt/nuphos-runtime/dsh-login.mjs`         | Signs DeepSeek Harness in with an API key or a DeepSeek account: boots the `acp` profile with a `--patch` overlay that swaps the ACP server for DSH's web server on loopback and `dsh-sign-in.mjs`, which asks DSH's own services to store the key or run the browser sign-in; the user pastes back the loopback address the browser lands on                      |
| `/opt/nuphos-runtime/antigravity-login.mjs` | Runs the official `agy acp --login`: reports its Google authorize URL and passes the code or callback URL back over stdin; the CLI owns the credential store                                                                                                                                                                                                       |
| `/opt/nuphos-runtime/claude-login.mjs`      | Drives `claude auth login`: reports the authorize URL, passes back the code the user pastes, and leaves the credential in `~/.claude`                                                                                                                                                                                                                              |
| `/usr/local/bin/nuphos-sync-skills`         | Fetches the workspace's skill bundle and swaps it in atomically — pushed by the provisioner for a managed pod, run per session by `runtime-defaults.mjs` for a self-hosted one                                                                                                                                                                                     |
| `/usr/local/bin/nuphos-seed-codex-auth`     | Seeds Codex credentials from a mounted secret, once per credential revision                                                                                                                                                                                                                                                                                        |

`OPENAB_AGENT_COMMAND` names the patched adapter, and `claude` on `PATH` is the
same native CLI the Claude adapter runs.

### Session restoration diagnostics

Native `session/load` and `session/resume` write a bounded `session-restore.json`
snapshot in the conversation's persistent CLI home (the agent's `$HOME`). Each
attempt retains its predecessor as `session-restore.previous.json` and also emits `agent.session.restore`
JSON records on stderr. The file is mode 0600 and is replaced atomically.

Records contain the conversation ID, attempt ID, process ID, operation, timestamps,
elapsed milliseconds, and phase transitions. Common phases are `skills-sync` and
`adapter-restore`; Claude additionally reports `provider-update`, `sdk-session`,
`history-replay`, and `publish-state`. No prompts, environment values, transcript
contents, or native error messages are recorded.

Read the snapshot (or its predecessor after one retry). A `running` record means the
adapter never recorded completion: correlate its time and process ID with the
gateway timeout, process exit, and pod events. It does not by itself prove a
timeout. `failed` means the adapter threw; `completed` means it returned. These
records locate a stalled phase, not necessarily its underlying SDK or filesystem
cause. Storage failures never prevent restoration. Persistence across pod
replacement depends on the runtime home volume, as for native session history.

### Command-line tools

The image ships only what the agent loop and the skills use on every turn:
`git`, `gh`, `jq`, `ripgrep`, `curl`, `python3` (with `venv`), `kubectl` and
`zeabur`. Every other tool a skill may reach for is a small shim on `PATH` that
installs the pinned release the first time it runs and then hands over to it, so
`aws s3 ls` works as it always did — the first call just takes longer and needs
network access.

| Tool                                         | Commands                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| AWS CLI v2                                   | `aws`                                                                       |
| Google Cloud CLI                             | `gcloud`, `gsutil`, `bq`, and `gke-gcloud-auth-plugin`                      |
| mongosh                                      | `mongosh`                                                                   |
| PostgreSQL 17 client                         | `psql`, `pg_dump`, `pg_dumpall`, `pg_restore`, `pg_isready`                 |
| MariaDB client                               | `mariadb`/`mysql`, `mariadb-dump`/`mysqldump`, `mariadb-admin`/`mysqladmin` |
| Hetzner, Volcengine, Aliyun, Linode, Tencent | `hcloud`, `ve`, `aliyun`, `linode-cli`, `tccli`                             |
| Helm, Tailscale                              | `helm`, `tailscale`, `tailscaled`                                           |
| C/C++ toolchain                              | `gcc`, `g++`, `cc`, `c++`, `make`, binutils                                 |
| FFmpeg 7.1                                   | `ffmpeg`, `ffprobe`                                                         |

Versions, download URLs and SHA-256 checksums are pinned in
[`image/tools/manifest.json`](image/tools/manifest.json); a download that does not
match is discarded. The Debian packages (the database clients, the toolchain and FFmpeg)
are fetched with `apt-get` as the unprivileged user and verified against the
archive's signatures, then unpacked rather than installed. `nuphos-tools list`
shows what is installed, and `nuphos-tools install <tool>` (or `--all`) fetches
ahead of time.

Tools install under `/home/node/.nuphos-runtime/tools` (override with
`NUPHOS_TOOLS_DIR`), so they last exactly as long as the home directory does:

- **Mexerica-provisioned pods** mount a persistent volume at `/home/node`, so a
  tool is fetched once per runtime and survives restarts and image upgrades. An
  image that pins a newer version installs it on first use and removes the old one.
- **A self-hosted container** keeps them across restarts only with a volume at
  `/home/node` (see [Running one](#running-one)). Without one, each new container
  fetches a tool again the first time it is used.

Concurrent first calls wait on a per-tool lock, so a tool is only ever fetched
once. Progress goes to stderr; stdout stays the tool's own.

Everything runs as uid/gid 1000 (`node`) with all capabilities dropped. Nothing
in the image requires root at runtime.

### What is not in the image

No credentials, and no prompts. The agent's system prompt, its MCP servers, its
skills and its per-turn credentials are all delivered at runtime by the backend
over ACP, or fetched at startup. An image is the same for every workspace.

## Building

Two builds, in order. The base is the gateway, built from `openab/`; the
runtime image takes only the `openab` binary from it and builds everything
else on `node:26-trixie-slim`. `BASE_IMAGE` must be set — there is no
default, so nothing bakes a registry path into the published image.

```sh
git clone https://github.com/guilherme-vasques-ltda/mexerica-power.git
cd mexerica-power/apps/runtime

docker build -t openab-base:local openab

docker build -f image/Dockerfile \
  --build-arg BASE_IMAGE=openab-base:local \
  --build-arg OPENAB_BUILD_SHA=$(git rev-parse --short=12 HEAD:apps/runtime/openab) \
  --build-arg RUNTIME_PROVIDER=codex \
  -t nuphos-runtime-codex:local image
```

For the other runtimes use `RUNTIME_PROVIDER=claude-code`, `grok`, `antigravity`, `opencode`, `hermes` or `dsh`. Any image with
the binary at `/usr/local/bin/openab` works as `BASE_IMAGE`, including a
published `X.Y.Z-base-<provider>` tag.

Rebuilding the runtime image alone does not pick up a change to the gateway:
the `openab` binary comes from the base, so a change under `openab/` only
reaches users through a rebuild of both.

## Running one

Mexerica publishes runtime images to
`ghcr.io/guilherme-vasques-ltda/mexerica-runtime:<version>-<provider>`.
Give it a persistent home and start it (replace `<version>` with a published
tag such as `0.1.89`):

```sh
docker run -d --name nuphos-runtime -p 8080:8080 \
  -v nuphos-runtime-home:/home/node \
  ghcr.io/guilherme-vasques-ltda/mexerica-runtime:<version>-codex
```

Use `<version>-claude-code` for a Claude Code runtime (or `grok`, `antigravity`,
`opencode`, `hermes`, `dsh`).

Then open its base URL in a browser (`http://<host>:8080/`, or its `https://`
address once TLS is in front). A fresh volume shows a setup page: choose a console
password of 12 characters or more, or let the runtime generate one. A generated
password is shown once and also written to the container log; one you choose is
never logged. Setup stays open for 30 minutes after each start
(`OPENAB_RUNTIME_SETUP_WINDOW_SECS`); after that the page asks you to restart the
container to reopen it. Set the password right after deploying, because until then
whoever opens the page first chooses it.

From then on the same page is the runtime's console. Sign in with the password to:

- connect the runtime to a Mexerica team (see [Connecting it to Mexerica](#connecting-it-to-mexerica));

The page at the base URL answers in every state and always shows the runtime's
provider and version, never a password or key, so it doubles as a status page.

A team's key is the only thing standing in front of an agent that holds your
workspace's cloud credentials, so `/acp` refuses any upgrade that does not present
a connected team's key or the deployment key (`401`). Before the runtime is set up,
it refuses every upgrade. Everything else ACP needs is already set in the image. To
turn ACP off entirely, set `OPENAB_ACP_ENABLED=false`.

The image ships a default `/etc/openab/config.toml`, so nothing has to be
mounted for the container to start. openab reads that one path and merges
nothing, so your own file replaces the default outright:

```sh
-v ./config.toml:/etc/openab/config.toml:ro
```

The baked default holds only what is true of the image — the agent's working
directory, its MCP call timeouts, the `BASH_ENV` guard, and for Codex the
containerized `agent-full-access` mode. If you replace it, keep
`working_dir = "/workspace"` under `[agent]`: openab ignores the directory a
client asks for and otherwise runs the agent in `$HOME`, where the team's skills
never land. Anything sized to a particular deployment, such as
`[pool]` capacity or per-tool memory ceilings, is left to whoever knows the
container's limits. The agent command itself is not pinned there: it stays on
`OPENAB_AGENT_COMMAND`, which each variant's image sets. See
[OpenAB's documentation](https://github.com/openabdev/openab) for the rest of
`config.toml`.

A conversation left idle for 30 minutes has its agent process stopped, which frees
its memory. The next message starts it again with the same history. A conversation
that is answering, waiting for an approval or running a background task is left
alone. Change the time with `idle_hibernate_secs` under `[pool]`, or with
`OPENAB_IDLE_HIBERNATE_SECS`; `0` turns it off for that runtime. On the backend,
`MEXERICA_IDLE_HIBERNATION=false` turns it off for every connected runtime.

### What each provider needs beyond the password

Each runtime owns its own login. Mexerica never stores the account and never sends
one to a runtime it did not provision; it only shows what the runtime reports.

| Variant       | Sign in on the host                                                                            | Credential                                     |
| ------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `claude-code` | `docker exec -it nuphos-runtime claude auth login` (or run `claude` and use `/login`)          | `/home/node/.claude/.credentials.json`         |
| `codex`       | `docker exec -it nuphos-runtime codex login --device-auth`                                     | `/home/node/.codex/auth.json`                  |
| `grok`        | `docker exec -it nuphos-runtime grok login --device-auth`                                      | `/home/node/.grok/auth.json`                   |
| `antigravity` | Sign in from the app (below)                                                                   | Official CLI keyring (status via `agy models`) |
| `opencode`    | None for its free models; `docker exec -it nuphos-runtime opencode providers login` for others | `/home/node/.local/share/opencode/auth.json`   |
| `hermes`      | Sign in from the app (below)                                                                   | `/home/node/.hermes/auth.json`                 |
| `dsh`         | Sign in from the app (below)                                                                   | `/home/node/.dsh/.credentials.yaml`            |

You can also sign in from the app once the runtime is connected (see below). Either
way the credential is written inside the container, so mount the `/home/node` volume
from the quick start to keep it.

For Claude Code there is a third option: set `CLAUDE_CODE_OAUTH_TOKEN` on the
container yourself, for example to a token from `claude setup-token`. That token
takes precedence over any stored login, so the runtime then turns off sign-in from
the app and does not report a sign-in state.

### Connecting it to Mexerica

A runtime joins a team as a computer: it connects out to the Mexerica backend, so Mexerica
never needs its address. Create a one-time token with `nuphos-admin join-token`, then
start the runtime with `mexerica agent --join` (see "Join a server as a computer" in
`deploy/compose/README.md`). The console no longer pairs a runtime with a team by
address, and the Mexerica backend rejects that request.

A team's connection shows as waiting until Mexerica first uses it. Revoking it in the
console closes its sessions at once, and Mexerica then reports the connection as
revoked until someone connects the runtime again. Removing the runtime from a team in
Mexerica revokes that team's key on the runtime as well.

Each team only sees its own conversations on the runtime: its session list, stop,
steering and approvals cover the sessions it started, and it cannot resume another
team's. A connection made with the runtime password from 0.0.x, or with
`OPENAB_ACP_AUTH_KEY`, still sees every session.

That is not isolation. All connected teams still share this one runtime: one
filesystem (an agent working for one team can read and change files another team's
agent wrote), one provider sign-in and account, and the same installed tools. Connect
it only to teams that may share them.

Mexerica conversations have separate CLI homes under
`~/.nuphos/session-homes/<sha256-conversation-id>`. Both adapters give shell tools
that conversation's `HOME`, XDG directories, and explicit config paths for gcloud,
gh, AWS, Kubernetes, Azure, Docker, Git, npm and GPG. Exactly ten caches stay in
the runtime home and are shared by every conversation: `GOCACHE`, `GOMODCACHE`,
`BUN_INSTALL_CACHE_DIR`, `PLAYWRIGHT_BROWSERS_PATH`, `PIP_CACHE_DIR`,
`UV_CACHE_DIR`, the npm cache (`npm_config_cache`, `<runtime home>/.npm`), the pnpm
store (`<runtime home>/.local/share/pnpm/store`, set through `pnpm_config_store_dir`
and the conversation's `pnpm/rc`), pnpm's registry metadata (the `metadata*`
directories under the conversation's `$XDG_CACHE_HOME/pnpm` link into
`<runtime home>/.cache/pnpm`; the rest of that directory stays per conversation) and Gradle's `caches/` (the conversation's
`~/.gradle/caches` links to `<runtime home>/.gradle/caches`; `gradle.properties`
stays per conversation). Cargo's registry is not shared: Cargo locks it from
`CARGO_HOME`, so two homes sharing one registry would not see each other's lock. `XDG_CACHE_HOME` remains
per conversation because some tools keep login state there. On the OpenCode
runtime, `$XDG_DATA_HOME/opencode` (OpenCode's login and sessions) links to the
runtime home; the rest of `XDG_DATA_HOME` stays per conversation. On the DeepSeek
Harness runtime, `DSH_HOME` (its login, profiles and sessions) is the runtime
home's `.dsh`. Go does not
re-authenticate cached modules, so a private module fetched with one
conversation's Git credentials is readable by every conversation on the runtime.
The same holds for packages pip and uv fetch from a private index, and both reuse
wheels built locally without checking them again.
The home persists across
new/load/resume and token refresh; existing runtime-global credentials are never
copied into it. Once a conversation is archived and the runtime reports no live
session for it, the backend's hourly sweep removes its home, logins included,
unless a process still runs with that HOME. A turn after unarchiving starts like
a new conversation. Re-run credential setup inside the conversation after upgrading.
The agent provider's own login remains runtime-owned so this does not require a
new Claude/Codex login. Desktop bundles use the same adapter behavior.

This prevents accidental configuration collisions, not access by another process
running as the same OS user. Shared workspaces, installed tools, provider settings
and OS credential stores remain shared. Skills should respect the session paths;
in particular, GitHub installation tokens must be stored in the session's gh
config directly, not through `gh auth login` (even `--insecure-storage` can touch a shared OS keychain). Changing runtime-global
settings is possible but strongly discouraged unless the user understands the
impact on other sessions and explicitly requests that scope. Use separate runtimes
when a filesystem security boundary is required.

Everything else a Mexerica-provisioned pod has always had is already in the image,
so the agent reaches Mexerica's own tools as soon as it is connected — the container
only has to be able to resolve and reach the backend they are served from. The
team's skills arrive the same way: for a runtime it did not provision, the backend
hands each session a short-lived bundle address, and the runtime fetches the bundle
itself.

Teams that share a runtime share its workspace, so only the built-in skills, the same
for every team, are put there (`.claude/skills`, and `.agents/skills` and `skills`,
which link to it). The runtime owns those paths. Skills that you or an agent put at one
of them are offered to no session: when one starts, or later, they are moved to a `kept-*`
directory beside it (`.claude/kept-skills-…`), never deleted, and the runtime's log
names it. A `.claude` or `.agents` that is itself a link is moved the same way, and what
it points to is not touched. To use a skill of your own, add it to the team or to your
personal skills.

A session keeps its team's whole bundle in a temporary directory of its own
(`team-skills.mjs`), which goes with its process. Claude Code gets that directory as a
plugin; every other agent finds the team's own skills in the conversation's
`~/.agents/skills` (`~/.codebuddy/skills` for CodeBuddy). Each session starts from a
full download and keeps the revision in memory, so nothing left on disk is taken for a
team's skills, and one whose download fails starts without them. Like the session home,
this is not a filesystem boundary. The init container of a provisioned pod puts its team's whole
bundle in the workspace; the first session there reduces that to the built-in skills,
and gets the team's like any other session.

The same address also serves the conversation owner's personal skills, on the owner's
own turns only; a guest's turn gets none. The Claude adapter installs them in
`personal-skills/` under the conversation's session home and adds that directory to
the session, so no other conversation on the runtime loads them. It syncs them again
before each prompt, because the sender can change between the turns of one
conversation, and rebuilds the session when they changed. When a team skill has the
same name, Claude Code uses the team skill. Like the session home, this is not a filesystem boundary.

`GATEWAY_ALLOWED_USERS` is baked as the gateway-wide trusted-sender list, not an ACP
switch. If you also enable Discord, Slack or LINE on the same container, **add**
their sender ids to it rather than replacing the baked value, or those platforms
are denied instead.

To rotate a team's key, remove the runtime in Settings → Computers and join it again
with a new token. A runtime
without the console rotates its password by changing `OPENAB_ACP_AUTH_KEY` (or
replacing the stored file and restarting) and then updating it in Mexerica.

#### Separate operator key

The operator credential is derived from the password unless you set
`OPENAB_ACP_CONTROL_KEY` yourself, in which case the runtime uses yours. Only a
Mexerica-provisioned pod needs that: the provisioner issues both keys from its own
Secret. A self-hosted runtime gains nothing from a second value — anyone holding
the password can already run code in the container through the agent.

#### Upgrading from 0.0.x to 0.1.0

0.1.0 turns the console on. A volume that already has
`/home/node/.nuphos-runtime/auth-key` needs no setup: that password becomes the
console password, and every team already connected with it keeps working. The
console lists them together as "Connected with the runtime password". To give each
team its own connection, join the team as a computer, then revoke the password
connection in the console. The `auth-key` file is left in place and never rewritten.

#### Upgrading from 0.0.6 or earlier

Those images need more than the password. 0.0.5 and earlier carry none of the ACP
environment, so without `OPENAB_ACP_MCP_SERVERS=true` the agent gets no Mexerica
tools, and without `GATEWAY_ALLOWED_USERS=acp_client` the runtime accepts a session
and then refuses its first prompt. Before 0.0.7 none of them derive the operator
key, so a runtime connected with only its password gets no status and no Codex
sign-in, and none create `/workspace`, so skills never land. Moving to 0.0.7 needs
no change to how the runtime is connected.

#### Upgrading a Claude Code runtime from 0.0.12 or earlier

Mexerica used to store a pasted Claude Code token and send it with every session. It
no longer does. Before upgrading Mexerica, sign the runtime in with one of the options
above, or its sessions will fail with "sign in required".

### Signing in from the app

Once a runtime is connected, press **Sign in** on its card, or use **Agent sign-in**
in the runtime's console. Either way the provider's own sign-in runs inside the
container, so you don't need a shell on the host. Only one sign-in runs at a time:
starting one, in the console or from Mexerica, stops any sign-in already running.

- **Codex:** the app shows a device code to enter on the ChatGPT page.
- **Grok Build:** the app shows a device code to confirm on the xAI page.
- **Antigravity:** the app opens Google's sign-in page. Google then sends the browser
  to `https://antigravity.google/oauth-callback?…`; paste the code that page shows, or
  its whole address, into the app, and `agy acp --login` reads the code from either.
  Images with an older CLI send the browser to `http://127.0.0.1:<port>/…` instead,
  which does not load because that address is inside the container; paste the whole
  address and it is delivered there.
- **Claude Code:** the app opens Claude's sign-in page. After you approve, that page
  shows a code; paste it into the app. The code reaches `claude auth login` in the
  container through the operator channel (`_openab/runtime/login/input`).

The credential the flow creates stays in the container. Only the device code, the
authorize link, and the pasted code cross the wire. Afterwards the runtime reports
whether it holds a credential, so the card stops asking. Keep the `/home/node`
volume, or the sign-in is lost with the container. Claude Code images up to v0.0.12
ship a gateway that cannot relay the pasted code; on those the app reports that and
you sign in on the host instead.

The published images carry the two settings that enable this: the sign-in command
and the credential path. A hand-built image has to pass them itself:

```sh
# Codex
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/codex-login.mjs --install' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.codex/auth.json
# Claude Code
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/claude-login.mjs --long-lived' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.claude/.nuphos-oauth-token.json:/home/node/.claude/.credentials.json
# Grok Build
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/grok-login.mjs' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.grok/auth.json
# Antigravity
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/antigravity-login.mjs' \
--build-arg RUNTIME_AUTH_FILE=
# OpenCode
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/opencode-login.mjs' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.local/share/opencode/auth.json
# Hermes Agent
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/hermes-login.mjs' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.hermes/auth.json
# DeepSeek Harness
--build-arg 'RUNTIME_LOGIN_COMMAND=node /opt/nuphos-runtime/dsh-login.mjs' \
--build-arg RUNTIME_AUTH_FILE=/home/node/.dsh/.credentials.yaml
```

To self-host the rest of Mexerica, see
[`deploy/compose/README.md`](../../deploy/compose/README.md),
[`deploy/helm/README.md`](../../deploy/helm/README.md),
[`deploy/railway/README.md`](../../deploy/railway/README.md), and
[`deploy/mexerica/README.md`](../../deploy/mexerica/README.md).

## Versions and tags

The version in `package.json` is the image's version. To release, merge a pull
request that bumps it: the `Release runtime` workflow then tags that commit
`runtime-vX.Y.Z` and publishes every provider from the tag. A push that leaves the
version on an existing tag publishes nothing. Builds always run `main`'s workflow
definition against a commit reachable from `main`.

Each release publishes four tags per provider, each one image for both
linux/amd64 and linux/arm64:

| Layer               | Semantic tag             | Revision tag                       |
| ------------------- | ------------------------ | ---------------------------------- |
| Runtime             | `X.Y.Z-claude-code`      | `commit-<runtime-sha>-claude-code` |
| Runtime             | `X.Y.Z-codex`            | `commit-<runtime-sha>-codex`       |
| Runtime             | `X.Y.Z-grok`             | `commit-<runtime-sha>-grok`        |
| Runtime             | `X.Y.Z-antigravity`      | `commit-<runtime-sha>-antigravity` |
| Runtime             | `X.Y.Z-opencode`         | `commit-<runtime-sha>-opencode`    |
| Runtime             | `X.Y.Z-hermes`           | `commit-<runtime-sha>-hermes`      |
| Runtime             | `X.Y.Z-dsh`              | `commit-<runtime-sha>-dsh`         |
| Base (gateway only) | `X.Y.Z-base-claude-code` | `<openab-tree12>-base-claude-code` |
| Base (gateway only) | `X.Y.Z-base-codex`       | `<openab-tree12>-base-codex`       |

Runtime revision tags name the full monorepo commit, so SDK and toolset changes
get distinct tags even when OpenAB is unchanged. Base revision tags name the git
tree of `openab/`, so they change only with the gateway source. A blank `release_tag` publishes only revision tags; only
a matching `runtime-vX.Y.Z` publishes semantic version tags.

Mexerica pins runtimes by immutable digest, never by tag:

```text
ghcr.io/guilherme-vasques-ltda/mexerica-runtime@sha256:...
```

Publishing an image rolls nothing out. Each runtime is moved to a new digest
deliberately.

Images published before this repository existed live under the earlier package
name `ghcr.io/zeabur/nuphos-openab-runtime`. That package is retained, read
only, so runtimes pinned to one of its digests keep resolving; everything new
is published here.

## Relationship to openabdev/openab

[`openab/`](openab) is the gateway, vendored from
[`zeabur/openab`](https://github.com/zeabur/openab) (a fork of
[`openabdev/openab`](https://github.com/openabdev/openab)) at
`9638d34991fb0d0b29dbbd635bd1240c7c670d5d`, keeping only the crates the
binary is built from. It is MIT-licensed; see [`openab/LICENSE`](openab/LICENSE).
Fixes to the gateway or the ACP pool are made there, in this repository.

## Development

```sh
npm test                    # adapter and helper unit tests
```

The smoke tests exercise the real pinned adapters against an offline Codex App
Server fixture, so they need the adapter installed first:

```sh
npm ci --ignore-scripts --prefix image/codex-acp
node test/codex-acp-smoke.mjs image/codex-acp/node_modules/@agentclientprotocol/codex-acp/dist/index.js
```

CI runs all of them on every pull request, builds both runtime images on a
published gateway base, and smoke-tests them, including a first-use install of
an archive tool, a Debian-package tool and the C toolchain. The gateway base is
a Rust build, so it is built only when an image is published.

The console needs a gateway built from `openab/`, so its smoke test
runs against a local build rather than in PR CI. Build the base and the image, start
the image on a free port, and drive it from the host:

```sh
docker build -t nuphos-openab-base:local openab
docker build image --build-arg BASE_IMAGE=nuphos-openab-base:local \
  --build-arg RUNTIME_PROVIDER=claude-code -t nuphos-runtime:local
docker run -d --rm --name nuphos-console-smoke -p 127.0.0.1:48080:8080 nuphos-runtime:local
node test/console-smoke.mjs http://127.0.0.1:48080
```

To check an upgrade instead, start the image on a volume whose
`.nuphos-runtime/auth-key` holds a password and pass `--legacy <password>`.

## Licence

Apache-2.0 — see [LICENSE](LICENSE).

The images built from this repository bundle third-party software under its own
licences, including software that is not open source: `@anthropic-ai/claude-code`
and the Claude Agent SDK are distributed under Anthropic's commercial terms.
[NOTICE](NOTICE) lists what is included and under what terms. The Grok Build CLI
(xAI) and the Antigravity ACP server (Google) are not in the images; a runtime
downloads them from their vendors on first use, under the vendors' terms. Nuphos
and Zeabur are not affiliated with, endorsed by, or sponsored by Anthropic,
OpenAI, xAI or Google.

### Automatic Claude SDK updates

`Update Claude SDK` checks npm's stable `latest` when run by hand (**Run
workflow**). Every runtime release pull request already includes the latest SDK
and Codex CLI, so it has no schedule. A newer SDK in the same major updates the SDK
override, lockfile and Dockerfile assertion together. Helpers, patched Claude
adapter regressions, an image build and native model discovery must pass before
it opens (or refreshes) the `runtime/update-claude-sdk` pull request with the
update and a runtime patch bump. Merging that pull request releases it through
`Release runtime`. No change means no pull request; SDK major changes require
manual review.

main only takes signed commits through a reviewed pull request, so the workflow
creates its commit with the GitHub API and never pushes to main. The pull request
is opened with `GITHUB_TOKEN`, which needs **Allow GitHub Actions to create and
approve pull requests** enabled; such pull requests do not trigger CI, so the
workflow's own checks are the gate. That setting is off in this repository, so
the step that opens the pull request fails; put the update in the runtime
release pull request instead. If publication fails after tagging, rerun the
failed jobs, or run **Build runtime image** with that tag; do not create another
version merely to retry. Publishing does not update Mexerica's configured runtime
version or the Desktop's pinned runtime commit; those remain separate deployment
steps.

### Release changelogs

[GitHub Releases](https://github.com/guilherme-vasques-ltda/mexerica-power/releases?q=runtime-v) is the runtime
changelog. Tagged builds publish a release only after all requested provider images
succeed. Notes include commits since the previous tag (including automated SDK
updates), bundled SDK/CLI and adapter versions, image tags and a full comparison
link. Untagged builds do not create releases. Reruns preserve existing notes and
human edits. Every release, manual or automatic, uses this same path.

### Automatic Codex CLI updates

`Update Codex CLI` checks npm's stable `latest` when run by hand. It updates the pinned CLI and lockfile, runs the
Codex adapter, active-turn steering and real CLI environment-isolation regressions,
then builds and smoke-tests a candidate image including prompt-free model discovery.
Only passing updates open (or refresh) the `runtime/update-codex-cli` pull request
with a runtime patch bump; merging it releases. No change opens nothing; major CLI
changes require manual review. If both update pull requests are open, they bump
the same version: merge one, then run the other again to rebase it.

Both ACP adapters remain pinned: Mexerica patches their bundles, so adapter upgrades
require a reviewed patch port and compatibility tests. CLI/SDK updates are scripted;
ACP adapter updates are not. Deployment to existing runtimes remains separate.

The Codex candidate-image probe runs without an account: an explicit native
`Authentication required` response is expected and recorded as such. Other errors
remain fatal. Model/session/config behavior is exercised separately against the
App Server fixture; CI never supplies a customer's credential or sends a prompt.

## Monorepo migration and publishing cutover

Runtime sources, tests and the pinned OpenAB gitlink live in `apps/runtime`.
Run the commands in this README from that directory. Workflows live at the
repository root as `.github/workflows/runtime-*.yml`; shell steps run here,
while Docker build contexts are explicitly relative to the repository root.
Runtime versions remain independent of Backend and Desktop versions. Runtime
releases use `--latest=false` so they do not take over the repository-wide
latest release used by other components.

In Mexerica, the inherited `runtime-release.yml` workflow is repo-gated and
disabled; images are published to
`ghcr.io/guilherme-vasques-ltda/mexerica-runtime` via
[`mexerica/README.md`](mexerica/README.md). If you adapt the inherited GitHub
Actions workflow for a fork, update its repository gate and GHCR package target
before setting `RUNTIME_PUBLISH_ENABLED=true`, and ensure the package is public
so runtime hosts can resolve manifests and pull images anonymously:

1. Finish the runtime CI (both provider images and adapter smoke tests).
2. Configure the image-build job to publish with `GITHUB_TOKEN` (`packages: write`)
   to your target GHCR package, grant your repository's Actions access if the
   package already exists, and make the package public before enabling
   managed-agent updates or documenting pulls.
3. Freeze any older repository's manual and scheduled releases, wait for active
   publishes to finish, and reconcile `package.json` with its final version.
   Never run two repositories' publishers concurrently. Before tagging or publishing
   a semantic version, every workflow checks the public legacy tags and refuses
   a version that is not strictly newer than all legacy stable versions. Lookup
   failures stop the release. For example, legacy `v0.1.10` reserves `0.1.10`;
   reconcile the baseline to at least `0.1.10` before a patch release of `0.1.11`.
4. Enable publishing and dispatch **Release runtime** with a patch bump and
   both providers. Verify both images and the `runtime-vX.Y.Z` GitHub release.
   Deploying those images to existing runtimes is a separate operation.

Backend update discovery filters stable `runtime-vX.Y.Z` releases and follows
pagination past other components' releases. Mexerica releases resolve from
`ghcr.io/guilherme-vasques-ltda/mexerica-runtime` (configured via
`MEXERICA_RELEASES_REPOSITORY` and `MEXERICA_RUNTIME_IMAGE_REPOSITORY`);
existing image references and explicit historical version pins can still resolve
from legacy packages. CI and candidate builds retain their existing published
gateway base until a new base is available. Desktop's local adapter bundle
retains its existing pinned source commit during this migration; changing that
bundle is a separate runtime upgrade.

The initial source snapshot is imported from
[`zeabur/nuphos-runtime@ce0cfc0`](https://github.com/zeabur/nuphos-runtime/commit/ce0cfc06112cacff63365d7cd0953f8ebc32e64c); its original
history remains available there. Preserve this directory's LICENSE and NOTICE.

## Reply images

The patched Claude Code and Codex adapters upload inline Markdown image references
inside the session workspace automatically. The same patch is bundled with Desktop
local runtimes. Supported files are PNG, JPEG, GIF and WebP up to 5 MiB, with at most
eight references and a 20-second upload budget per reply segment. Paths are checked
against the real workspace boundary; files outside it and SVGs are rejected. Code
examples and remote image URLs remain unchanged. Move output files into the session
workspace before referencing them.

Desktop resolves the persisted transfer-group reference using the viewer's own
credentials, shows an inline preview and download action, and displays the transfer
expiry. Existing transfer retention and creator-only authorization still apply;
this does not grant teammates access to another member's attachments. Expired files
must be regenerated or uploaded again. Upload failures produce a visible explanation;
ask the agent to resend the image to retry. The inline Retry button refreshes a failed
preview URL, not an expired transfer. Old replies can be processed when their native
session history is replayed, provided the original files still exist. Other ACP
providers continue using the explicit file-transfer workflow.

Only Desktop understands the reply-image marker in this initial implementation.
iOS, Android and channel deliveries currently receive an unsupported URL; their
inline previews are not enabled by this change. Shared-session teammates retain the
existing creator-only denial and see an unavailable image. In-memory deduplication
does not survive adapter restarts, so replaying native history can create another
transfer. If the session workspace is the entire home directory, all supported
images beneath that directory are eligible: use a dedicated workspace for a narrow
read boundary.

### Antigravity CLI

The existing `antigravity` provider runs the official CLI, pinned to 1.5.4 in
`image/tools/manifest.json`. This uses the urgent security-fix exception to the
seven-day dependency wait: 1.5.3 fixed terminal-sandbox isolation issues, and
1.5.4 is the minimum required for ACP turns that need a second permission
approval and for preserving a reloaded/resumed session’s mode; older versions
can hang those ordinary turns or silently reset their mode. It uses `agy acp --process-per-session`; the worker
flag is required for HTTP MCP servers. The explicit `--gemini-dir` flag keeps
the runtime-owned CLI directory stable when a conversation changes HOME. The shim keeps Mexerica turns sequential,
forwards the advertised ACP capabilities, and uses the same load/resume, cancel
and process-exit handling as the other native ACP providers.

Sign in from Mexerica or run `agy acp --login` in the runtime. Google shows an
authorization code (or callback URL) to paste back. When the sign-in fails, Mexerica
shows the CLI's own last line, with addresses and token-like strings removed. The CLI writes and refreshes
its own credentials; Mexerica neither copies OAuth tokens nor uses them in HTTP
requests. On desktop hosts Mexerica starts every `agy` process with
`AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, so the token is a file in the runtime's own
home (`.gemini/antigravity-cli/antigravity-oauth-token`), not an OS keyring entry.
A sign-in kept in the OS keyring by an older Mexerica is not migrated: sign in to
that runtime once more. Existing standalone ACP-server sign-ins are not migrated
either: sign in once with the official CLI after updating this image.

To run on Gemini Enterprise Agent Platform (formerly Vertex AI) instead, set
`AGY_ADC_AUTH=true`, `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION` (for
example `global`) on the container, plus `GOOGLE_APPLICATION_CREDENTIALS` naming
a mounted credential file unless the container already has Application Default
Credentials, such as GKE Workload Identity. `GOOGLE_CLOUD_QUOTA_PROJECT` is
optional. The baked config inherits exactly these variables, so a replacement
`config.toml` needs the same `inherit_env`. No sign-in is needed then.

To sign in with a Gemini Enterprise license seat (`GCP_GE_STANDARD` /
`GCP_GE_PLUS`) instead of pay-as-you-go ADC, run the interactive `agy` CLI once
in the runtime's own home directory with file-backed token storage enabled
(`agy acp --login` and `agy login --no-browser` only support personal Google
sign-in, and current `agy` releases no longer advertise ACP `oauth-business`).

- **Self-hosted container** (`USER node`, `HOME=/home/node`):
  `docker exec -it <container> env AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`
  (or `kubectl exec -it <pod> -- env AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`)
- **Desktop host**: the computer's own runtime signs in with the computer's `agy`, so
  run `agy` as usual. For an added runtime, use its `antigravity-home`:
  `HOME=/path/to/antigravity-home AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`

Select **Use a Google Cloud project**, then **Continue with Google Cloud** (or
**Use advanced SSO config**), finish Google sign-in and project/license
selection, and exit `agy`. Mexerica's `agy models` probe and `agy acp` reuse the
saved credentials. On containers, persist `/home/node/.gemini` across restarts.

`agy models` probes sign-in without starting a conversation or inference.
`OPENAB_RUNTIME_AUTH_COMMAND` runs the status helper and accepts only a JSON
boolean; failures report unknown, not signed out. Antigravity does not expose
account usage through this integration. Native scheduling and autonomous wakeups
are not guaranteed; use Mexerica triggers for durable scheduled work.

Desktop hosts with Antigravity CLI 1.5.0 or newer can add it using the existing
New runtime menu. Mexerica discovers `agy` on PATH and in the standard local bin
locations. Its native ACP adapter, login wrapper and model catalog reuse the
existing host and device tunnel. Install and update the CLI with Google's own
installer; Mexerica does not install or update it on a personal computer.

Real account sign-in, inference, and sign-in isolation across multiple local
instances need manual verification on each supported desktop platform. The
account-free test suite covers the CLI protocol and lifecycle, not those provider
services.

Use CLI 1.5.4 or newer on desktop hosts to include the upstream security and ACP lifecycle fixes.

Antigravity authentication boundary: on desktop hosts each Antigravity runtime keeps its
sign-in as a file in its own home, so one computer can run several independently
signed-in Antigravity runtimes. Mexerica on that computer must be Desktop 0.157.1 or CLI
0.37.3 or newer to add one; an older host is refused. Signing out, removing or resetting
an Antigravity runtime deletes that file, under the same rules as the other agents, and
does not touch the OS keyring sign-in that other Antigravity apps on the computer use.
Separate containers only isolate authentication when
operators also keep their OS keyrings, homes and mounts separate; Mexerica does not verify
that deployment property. No real-account cross-app login/logout has been tested.

### Live-call turns on Claude Code

For live-call turns, the Claude Code image advertises `mexerica-voice-turn.1`.
The backend checks the capability on the connection opening the session. These
turns use a fresh session with an empty working directory, a fixed list of
native tools (no shell), and no reuse of the conversation's normal runtime
session. Older or incompatible runtimes are asked to use written chat instead.
This does not turn on live calls.
