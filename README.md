<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/assets/logo/01-logo-mascote/png-pequeno-600px/mexerica-logo-mascote-escuro-pequeno.png">
  <img alt="Mexerica" src="brand/assets/logo/01-logo-mascote/png-pequeno-600px/mexerica-logo-mascote-claro-pequeno.png" width="360">
</picture>

# Mexerica

**Bots de IA que trabalham com o seu time, no mesmo chat.**
**AI Bots that work with your team, in the same chat.**

A Mexerica é um workspace de código aberto (Apache-2.0) para times que trabalham
com agentes de código. Cada Bot roda com a assinatura do Claude Code ou do Codex
que você já tem, num computador seu, e o time inteiro entra na mesma conversa:
todos veem as mesmas ferramentas em uso e conduzem o Bot juntos.

Mexerica is an open source (Apache-2.0) workspace for teams that work with
coding agents. Each Bot runs on the Claude Code or Codex subscription you
already have, on a machine you own, and the whole team joins the same
conversation: everyone sees the same tool calls and steers the Bot together.

> **Status:** early stage. There are no published installers or store apps yet;
> run it from source or self-host the server (see below).

## Features

- **Bots that keep working.** Give a Bot a name and a face and chat with it
  one-on-one. On a server you keep running, its turn continues after you close
  your laptop, and you can pick it up from the mobile apps.
- **Use the subscription you already pay for.** Claude Code and Codex each run
  behind an [ACP](https://agentclientprotocol.com) adapter and sign in with
  your own Claude or ChatGPT account, so there is no extra model charge on
  top. OpenCode, Grok Build and Antigravity runtimes are available too.
- **Run it where you want.** A runtime can be a remote machine you own or your
  laptop. Move a conversation between them and it keeps going.
- **A session is a room with your teammates.** Invite someone into a running
  session, or put people and Bots in the same group chat. Several people talk
  to the same agent, see the same tool calls, and steer together.
- **Share and sync skills and tools across your team.** Grant a skill or an
  integration once and every agent on the team has it, synced, rather than each
  person pasting a token into their own machine.
- **Designed for professional users.** The desktop puts a real GUI beside the
  conversation: Kubernetes, Grafana dashboards, alerts, logs and traces, plus
  GitHub and Linear for repositories, pull requests and issues. GitLab, AWS
  including ECS, GCP, Cloudflare, Linode, and your MongoDB and SQL connections
  sit alongside them.
- **A browser in the workspace.** Open web pages in a desktop tab beside the
  conversation, with its own history, instead of switching windows.
- **Add the agent to Slack or Discord.** One step drops the same agent into a
  channel the team already uses.
- **Triggers.** A schedule or a webhook starts a turn on its own, without
  anyone sitting in the chat.
- **Split the window.** ⌘D splits side by side and ⌘⇧D splits top and bottom,
  so you can watch several agent sessions at once.
- **Memory, with nothing to install.** Memory across the team, across agents,
  and across sessions is built in.

## Apps

| Path           | What it is                                                              |
| -------------- | ----------------------------------------------------------------------- |
| `apps/backend` | Bun/Hono API: accounts, teams, sessions, runtime registry, integrations |
| `apps/desktop` | Electron/Vite/React client — the workspace itself                       |
| `apps/runtime` | Claude Code / Codex container images, adapters and independent releases |
| `apps/ios`     | SwiftUI client: pick a session back up away from your desk              |
| `apps/android` | Jetpack Compose client                                                  |
| `apps/cli`     | Terminal client                                                         |

`apps/whatsapp-bridge` holds the WhatsApp Web link for WhatsApp by bot. It is a
separate process under **GPL-3.0**, not Apache-2.0 (see [License](#license)).

Build and test instructions live in each app's README:
[`apps/desktop`](apps/desktop/README.md), [`apps/ios`](apps/ios/README.md),
[`apps/android`](apps/android/README.md), [`apps/cli`](apps/cli/README.md) and
[`apps/runtime`](apps/runtime/README.md).

The clients point at the Mexerica server (`https://api.mexerica.app`) unless
you choose another. To use your own server, set its address on the client's
sign-in screen before you sign in (see [Self-hosting](#self-hosting)). The CLI
has no sign-in screen. It picks its server in this order: `NUPHOS_API_URL` (or
the older `ATLAS_API_URL`) when either is set, then the server of its own saved
sign-in, then the address saved by the Desktop sign-in screen, then
`https://api.mexerica.app`. Install the CLI in its private location and set `MEXERICA_CLI` as in
[`apps/cli`](apps/cli/README.md); it is not on `PATH`. Before you run `"$MEXERICA_CLI" login`, check those variables
(`env | grep -E 'NUPHOS_API_URL|ATLAS_API_URL|NUPHOS_LOGIN_URL'`) and set
`NUPHOS_API_URL` to your server's address or unset them. The browser sign-in
page uses `NUPHOS_LOGIN_URL` when it is set, so unset it unless it points at
your own server. To leave an older sign-in, check those variables first, then
run `"$MEXERICA_CLI" logout` before you change the address. Logout clears the local
sign-in and tries to revoke this device's token on the server the CLI points at
in that moment, but it ignores errors and timeouts, so the token can stay
valid. To be sure, run `"$MEXERICA_CLI" token list` and
`"$MEXERICA_CLI" token revoke <id>`
against that server before you sign out.

The site is [www.mexerica.app](https://www.mexerica.app), with the
[privacy policy](https://www.mexerica.app/privacy) and the
[terms of use](https://www.mexerica.app/terms). The web app is
[web.mexerica.app](https://web.mexerica.app).

## Code documentation

[`openwiki/`](openwiki/index.md) is a wiki of the code, generated from this
repository: architecture, backend, agent turns and runtimes, Desktop, mobile
apps, CLI, local development, self-hosting, releases and tests. Start at
[`openwiki/quickstart.md`](openwiki/quickstart.md).

## Releases

The release process (component-specific tags, required approvals and signing)
is described in [the release guide](docs/releases.md). Read it before planning
or cutting any release; the runtime has its own `runtime-vX.Y.Z` tags, covered
in [`apps/runtime/README.md`](apps/runtime/README.md). Automated releases may
only produce Patch or Minor versions — a Major needs an explicit manual `X.0.0`.

Mexerica does not publish builds or images yet. Downloads, images and update
channels named in the release guide belong to the upstream project, not to
Mexerica.

## Self-hosting

[![Docker Compose setup](https://img.shields.io/badge/Docker%20Compose-Setup-2496ED?logo=docker&logoColor=white)](deploy/compose/README.md)

`deploy/compose` brings up a complete, minimal stack with one
`docker compose up` — MongoDB, S3-compatible storage, the backend, and one agent
runtime. Start at [`deploy/compose/README.md`](deploy/compose/README.md).

[`deploy/mexerica`](deploy/mexerica/README.md) is a recipe for running Mexerica
on an Ubuntu server: the same compose stack with rootless containers and a
Cloudflare Tunnel in front (in Portuguese).

For Kubernetes, install the [Helm chart](deploy/helm/README.md). Railway
specifications are in [`deploy/railway`](deploy/railway/README.md).

What to know before you plan around it:

- **The runtime signs in to Claude itself**, once, from its own console. You
  supply your own account; there is no key to configure on the server.
- **Point the clients at your backend from the sign-in screen.** Desktop and
  iOS both have a "Self-hosted? Set API endpoint" link there, Android has
  **Server settings** on its welcome screen, and email sign-in works against
  any backend. Emailing codes needs a Resend key;
  without one, `nuphos-admin` in the backend image creates the first user and
  team and prints sign-in codes and server join tokens (see the
  [Helm README](deploy/helm/README.md#first-user-and-team)). A launch-time `NUPHOS_API_URL` (as
  `bun run dev` sets) is Desktop's starting endpoint and can still be changed.
- **Google sign-in does not work on a self-hosted server.** It goes through a
  hosted web page that a self-hosted backend does not have.
- **AWS by OIDC role and Tailscale by OIDC trust credential are off.** Their
  setup is hidden in the clients and refused by the server until it names this
  server's own issuer. Tailscale with its own OAuth client secret still works.
- **A self-hosted Android session gets no push notifications**, only local ones.

## Connected accounts

The GUI panes are not screenshots — the agent operates the accounts behind
them. Cloud providers are the sharpest case: AWS access is a cross-account
assume-role and GCP is service-account impersonation, so _your_ deployment's
identity has to be the trusted principal on the other side. A self-hosted
instance binds accounts to itself, not to any hosted service.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Before you open a pull request, run
the checks for the apps your change touches on your own machine: typecheck,
tests, lint, import-cycle and format checks (`bun run format:check` at the
root). Each app's README lists its commands. Today `bun run format:check`
also flags pages in `openwiki/` that came unformatted, so compare its list
with the list from the `main` branch: your change must not add files to it.

## Prerequisites

- Bun for `apps/backend`.
- Node.js 22 and pnpm 10 for `apps/desktop`.
- `jq` for `bun run test` at the repository root. The CI tests run the same filter as the workflow.
- Docker (Docker Desktop, or Docker Engine with Compose v2.24+) and `openssl` for the local stack `bun run dev` runs on.
- Rust, installed with [rustup](https://rustup.rs), for the Local runtime's `openab` binary, which
  `bun run dev` builds from `apps/runtime/openab`. The build installs the pinned toolchain itself.
- Google OAuth credentials and `NUPHOS_JWT_SECRET` for the auth flows.

## Formatting and Linting

Prettier is configured once at the repo root (`.prettierrc.json`), with per-app
overrides so each app keeps the semicolon/quote style it already uses. ESLint is
per-app, because each app has a different package manager and framework preset.

```bash
bun install          # at the repo root — installs Prettier
bun run format       # rewrite
bun run format:check # report only (what CI runs)
```

```bash
cd apps/backend  && bun run lint   # type-aware: no-floating-promises, no-misused-promises
cd apps/desktop  && pnpm lint      # react-hooks / react-refresh
```

### Optional pre-commit hook

A format-only hook lives in `.githooks/`. It is opt-in — enable it once per
clone:

```bash
git config core.hooksPath .githooks
```

It runs `prettier --check` on staged files only. It deliberately does not run
ESLint: the backend config is type-aware, so a lint pass builds a full
TypeScript program and is far too slow for a commit hook. Use
`git commit --no-verify` to bypass it.

## Local Development

From the repository root:

```bash
bun run dev
```

It starts the local stack, backend, runtime and Electron Desktop with isolated
configuration. Do not start Desktop on its own or use the web-only Vite server
as the default dev loop.

### End-to-end test

```bash
bun run e2e scripts/e2e/chains/1.ts
```

It starts a MongoDB, the backend, OpenAB and the Desktop app, all on free ports
and with a profile of their own, and walks the app through the flows people use
most: sign in, send a message and read the reply, queue a message and press
Stop, answer an agent's question from its card and from the Inbox. A scripted
agent stands in for the model, so no model account or network access is needed
and the run takes about a minute. It does not touch a running `bun run dev`.

It needs the dependencies of `apps/backend` and `apps/desktop` installed, an
`openab` binary (`node apps/desktop/local-runtime/prepare.mjs` builds one with Rust, or
set `OPENAB` to an existing one), and either `mongod` on the PATH or Docker.
Logs and a screenshot after each scenario are written to the directory the run
prints first; set `E2E_ARTIFACTS` to choose it.

The scenarios run in chains, one file each under `scripts/e2e/chains/`, and a
run takes one chain; CI runs each on a runner of its own. When a flow breaks after merge, the
pull request that repairs it adds the scenario that would have caught it.

### Parallel instances

Every worktree or clone can run `bun run dev` at the same time. All of them
share one Mongo / RustFS / runtime stack, whose secrets live in
`~/.config/mexerica/dev-stack.env` on macOS/Linux (or the Mexerica configuration
directory when overridden or on Windows). The first run copies the main checkout's
`deploy/compose/.env`, and takes the S3 keys from the running stack when there
is one. If that file and the running stack ever disagree, `bun run dev` stops
before recreating the stack under the other instances; copy the stack's keys
into the file, or wipe the stack with `bun run dev:reset`. Everything else derives from the instance
name, which is the checkout's directory name or `NUPHOS_DEV_INSTANCE`:

- the backend, Vite and DevTools (CDP) ports, each claimed free at start;
- the Desktop profile, `Mexerica Dev (<name> local)`;
- the Desktop sign-in, `cli.dev.<name>.yaml` in the Mexerica configuration directory;
- the logs, `$TMPDIR/mexerica-dev-logs/<name>/`.

Two checkouts with the same directory name, or two instances from one
checkout, need different `NUPHOS_DEV_INSTANCE` values. Sign-ins from the old
shared `cli.dev.yaml` are not carried over, so each instance signs in once; the
backend prints the email code in the dashboard.

```bash
bun run dev:instances           # name, state, ports, disk usage and worktree of each instance
bun run dev:instances rm <name> # stop it, then delete its profile, sign-in, logs and clean worktree
```

`rm` stops only that instance's own launcher and processes, and leaves the
shared stack and the main checkout alone. It does not remove a worktree that has
uncommitted changes. An e2e harness should attach to the `CDP` port that
`dev:instances` lists, never to a fixed port.

## Working Guidelines

`AGENTS.md` and `CLAUDE.md` point coding agents here, so this section is the
single source of repository rules for people and agents alike.

### Pull requests

- Open PRs ready for review. Use a draft only when the change is genuinely
  unfinished or a draft was asked for.
- Titles follow Semantic Commit Messages, e.g.
  `fix(agent): improve agent chat traces`, with no tool prefix such as
  `[codex]`.
- Develop and check backend-only changes from `apps/backend` and desktop-only
  changes from `apps/desktop`. A contract change that affects both lands in one
  PR so the API and the desktop client stay compatible.

### CI and runners

Every GitHub-hosted job in this repository shares one organization-wide limit
(20 concurrent jobs, of which at most 5 run on macOS), and GitHub has no job
priority. A pull-request job that holds a runner delays the merge queue and
releases, so:

- Use macOS runners only for steps that need Xcode or the iOS simulator. The
  macOS slots are the scarcest, and releases and TestFlight wait for them too.
- Give every job a `timeout-minutes` and every pull-request workflow a
  `concurrency` group with `cancel-in-progress: true`. A hung simulator or a
  superseded run otherwise holds a runner for hours.
- Never run a fork's pull request on a self-hosted runner. The
  repository is public, so that runner would execute anyone's code.

A workflow added only to capture screenshots or a recording for a pull request
lives on its own branch, so `workflow_dispatch` cannot start it:

- Gate each job on `[run]` in the commit message, e.g.
  `if: contains(github.event.head_commit.message, '[run]')`. Otherwise every
  push to the branch, including merges from main, runs it again.
- Delete the workflow file once the evidence is captured, and the branch with
  it. A leftover workflow keeps firing on later pushes.

### Backend environment variables

`apps/backend/src/config.ts` and the section files under
`apps/backend/src/config/` are the only place backend env vars are read and
documented. `src/config.env-sync.test.ts` enforces the rules below in CI.

- Read env only through the helpers in `src/config/env.ts` (`required()`,
  `optional()`, `bool()`, …), in the section that owns the feature. No other
  file under `src/` or `scripts/` may touch `process.env` or `Bun.env`; tests
  and the test's `BYPASS_ALLOWLIST` are the exceptions.
- Adding, removing or renaming a var updates `apps/backend/.env.example` in the
  same PR, with a comment and a sensible placeholder. Platform-injected vars
  (`HOSTNAME`, `GIT_SHA`, …) go in the test's `INFRA_ALLOWLIST` instead.

## License

[Apache-2.0](LICENSE), except `apps/whatsapp-bridge`, which is a separate program
under [GPL-3.0](apps/whatsapp-bridge/LICENSE) because the WhatsApp library it uses
depends on GPL code. The server only talks to it over a local socket and never
imports it. Attribution and third-party notices are in [NOTICE](NOTICE);
the name, logo and mascots are covered by [TRADEMARK.md](TRADEMARK.md).
