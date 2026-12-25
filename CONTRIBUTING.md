<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Contributing to Mexerica

## Before you write code

For anything beyond a small fix, open an issue first. A session here spans
several people, several machines and whatever accounts the team has connected,
so a change that looks local often is not — credential handling, team scoping
and agent permissions all have blast radius past the file you are editing.

For usage questions, self-hosting help, or early design discussions, use
[GitHub Discussions](https://github.com/guilherme-vasques-ltda/mexerica-power/discussions)
and check [SUPPORT.md](SUPPORT.md) first. All participation in this repository
and its community spaces is governed by our
[Code of Conduct](CODE_OF_CONDUCT.md).

If you are fixing something that is clearly broken, just send the pull request.

## Getting it running

`bun run dev` at the repository root. Prerequisites and the full local-stack
walkthrough are in the [README](README.md#local-development).

If you want the whole thing rather than a dev loop, `deploy/compose` brings it
up with one `docker compose up` — see
[`deploy/compose/README.md`](deploy/compose/README.md).

## Checks and CI for pull requests

Pull requests targeting `main` run automated CI on GitHub-hosted `ubuntu-24.04`
runners via
[`.github/workflows/mexerica-pr-checks.yml`](.github/workflows/mexerica-pr-checks.yml)
(**Mexerica PR checks**):

- **`changes` (Detect changed areas):** inspects changed paths with
  `scripts/mexerica/changed-areas.sh` from the base branch.
- **`dco` (DCO):** checks `Signed-off-by` trailers on all non-merge commits via
  `scripts/check-dco.sh`.
- **`format` (Format):** runs Prettier formatting ratchet
  (`scripts/mexerica/format-ratchet.mjs`) on changed files (files already
  unformatted on `main` only warn).
- **`scripts` (Scripts — tests + lint):** runs
  `bash scripts/mexerica/pr-checks.test.sh` and `bun run lint`.
- **`backend` (Backend):** typecheck, lint and the unit tests that need no
  database, when backend files change. Each task has its own machine, and
  `scripts/mexerica/lint-shard.mjs` splits the lint into parts that together
  find the errors `bun run lint` finds. Warnings show only in the local lint.
- **`desktop` (Desktop):** typecheck, lint, unit tests, component tests and
  `rtc-host`, split the same way, when desktop files change.
- **`ok` (Mexerica PR checks ok):** aggregate verdict job required for merge.
- **`heavy-tests` (Heavy tests — optional):** runs `apps/backend` `bun test` and
  `apps/desktop` `pnpm test` only when `MEXERICA_HEAVY_TESTS_RUNNER` is
  configured for same-repository PRs (never runs on fork PRs and is not part of
  `ok`).

Static security analysis also runs on pushes and pull requests to `main` (and
weekly) via
[`.github/workflows/mexerica-codeql.yml`](.github/workflows/mexerica-codeql.yml).
Inherited upstream workflows (`ci.yml`, `ios-ui.yml`, etc.) are repository-gated
and do not run on `guilherme-vasques-ltda/mexerica-power`.

Because the default PR check workflow runs typecheck, lint, format, and script
checks without full component unit test suites, run the local checks for every
workspace your change touches before opening a pull request. While you work,
`bun run check:changed --fix` lints, formats and runs only the guards that the
files you changed can break, in about a minute. The full commands:

```sh
bun run test                                                         # root tests (brand, scripts, eslint-rules, packages)
bun run lint                                                         # root lint (scripts/, eslint-rules/)
bun run check:cycles                                                 # import cycles
bun run format:check                                                 # Prettier check (or npx prettier --check <files>)
bash scripts/mexerica/pr-checks.test.sh                              # PR check script tests
node --test scripts/mexerica/oss-readiness.test.mjs                  # open-source readiness E2E suite
(cd apps/backend && bun run typecheck && bun run lint && bun test)   # backend
(cd apps/desktop && pnpm typecheck && pnpm lint && pnpm test)        # desktop
(cd apps/runtime && node --test test/*.test.mjs)                     # runtime
(cd apps/whatsapp-bridge && bun run typecheck && bun test)           # WhatsApp bridge (GPL-3.0-only)
(cd apps/cli && cargo test --locked)                                 # CLI (Rust)
```

If you modify the vendored OpenAB gateway under `apps/runtime/openab`, also run
`cargo test --locked` inside `apps/runtime/openab`.

Formatting is Prettier, configured once at the repository root (`.prettierrc.json`).
Lint is per-app, because each app has a different package manager and framework
preset.

Two lint rules surprise people, so they are worth stating up front:

- **Comment blocks are capped at three consecutive lines.** The rule's own
  message explains why: a long comment usually means the code below should be
  clearer, and decision history belongs in the pull request.
- **No nested ternaries, and complexity ceilings per function.** Both fire as
  warnings, not errors, but a reviewer will usually ask.

## What we look for in a pull request

`bun run pr:status <number>` says in one call where a pull request stands: its
state, its checks, the lines that failed and the review threads still open. With
`--wait` it answers when the checks finish. It needs the `gh` CLI, and only reads.

Say what the change does and why the problem exists, not just what you edited.
If there was a choice between adding something and removing something, say why
the subtraction did not work — that question comes up in review every time.

In UI copy, call a Mexerica team a team (in other languages, that language's
word for team), never a workspace. "Workspace" is only for a third-party
service's own workspace, such as Slack, Notion or Linear, and for the local file
workspace or working directory.

Any new or changed text a person sees ships in all 21 languages the apps
support. `node scripts/i18n-check.mjs` lists what is missing and helps fill it;
see "Localization (i18n)" in `README.md`.

Tests for behaviour, not for coverage. A test that would have caught the bug is
worth more than three that restate the implementation.

Pull requests get an automated review in addition to a human one. It will
sometimes be wrong; say so and explain why rather than changing code you believe
is correct.

## Verification before merge

A change is merged when it has been shown to work in the product, not when its
unit tests pass. Most regressions here sit between two components (the Desktop
app and the backend, the backend and a runtime), where each side's tests run
against a stand-in for the other and stay green.

Every pull request fills in **How this was verified** in its description:

- **The flow you exercised**, as the steps a person takes, on the real app or
  service the change runs in. A component harness or fixture counts only for
  what it renders; say so, and name what it does not cover.
- **The build and environment**: local stack, packaged app, simulator or
  device, and the operating system when it matters.
- **The result you observed**, with a screenshot or recording when the change
  is visible.
- **What you did not verify.** An honest gap is fine. A gap nobody mentioned is
  how a fix ships that does not fix the report.

Two rules on tests:

- **A bug fix comes with a test that fails without the fix.** If no test can
  express it, say why in the description, and describe the manual check instead.
- **A flow that broke after merge gets an automated end-to-end scenario** in the
  pull request that repairs it, in the cheapest harness that can express it.

A reviewer will ask for the missing piece rather than approve without it.
Changes with no behaviour to exercise (documentation, comments, renames,
dependency bumps covered by CI) can write "not applicable" and one line of why.

## Developer Certificate of Origin

This project uses the [Developer Certificate of Origin 1.1](DCO). Sign off
every commit you contribute to certify that you wrote it or otherwise have the
right to submit it under the project licence:

```sh
git commit -s
```

That appends a `Signed-off-by: Your Name <you@example.com>` trailer built from
your Git `user.name` and `user.email`. The name and email must match the commit
author exactly, except for Dependabot as noted below.

The `dco` job in `mexerica-pr-checks.yml` runs `scripts/check-dco.sh`
automatically on every non-merge commit in pull requests targeting `main`. When
checking locally before pushing, when CI is unavailable, or when auditing merge
commits on a pull request branch, a maintainer can run the check manually from a
trusted checkout of `main` with full Git history (without checking out the pull
request). If `git rev-parse --is-shallow-repository` prints `true`, run
`git fetch --unshallow origin` first. Run the following from the repository
root, replacing `15` with the pull request number:

```sh
pr=15
base=$(gh pr view "$pr" --json baseRefName --jq .baseRefName) &&
  git fetch origin "refs/heads/$base" &&
  checked_base=$(git rev-parse FETCH_HEAD) &&
  git fetch origin "refs/pull/$pr/head" &&
  checked_head=$(git rev-parse FETCH_HEAD) &&
  bash scripts/check-dco.sh "$checked_base" "$checked_head"
```

The script checks every non-merge commit in the pull request. It skips merge
commits, so list them separately and check each one's `Signed-off-by` line
against its author:

```sh
git log --merges --format='%h %an <%ae>%n%B' "$checked_base..$checked_head"
```

Do not merge if either check fails. Before merging, confirm that the target
branch still matches the one you checked. If the head or target changes,
repeat both checks. Use a merge commit to preserve the checked commits and
their attribution:

```sh
gh pr merge "$pr" --merge --match-head-commit "$checked_head"
```

The new merge commit created by GitHub records the integration. It is not a
commit contributed by the pull request and does not need a sign-off. Merge
commits already on the pull request branch are contributions and do need one.

If you forgot a sign-off, ask a maintainer how to proceed before replacing
published commits. Each author must sign off their own commits. Preserve any
conflict resolutions when replacing a merge commit.

A few rules that follow from what the sign-off certifies:

- **Only sign off for yourself.** Never add a `Signed-off-by` line for someone
  else, even with their permission; they add their own.
- **Keep other people's attribution.** When you squash, rebase or otherwise
  carry someone else's commits forward, keep their `Signed-off-by` (and
  `Co-authored-by`) lines and add yours below them; do not drop or rewrite
  them.
- **Commits made through GitHub** (the web editor, the API, automation) record
  the GitHub account as author. Sign off with exactly that name and email, as
  `git log --format='%an <%ae>'` shows it. Bots sign off as themselves, for
  example
  `github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>`.
  The one exception is Dependabot, whose own trailer
  (`dependabot[bot] <support@github.com>`) is accepted.

## Commit messages

Imperative subject, under about 72 characters, optionally prefixed with a scope
(`fix(desktop):`). Use the body to explain why the change is needed. Write
commit messages and the pull request description for the next maintainer.

## Dependencies

Every project commits its lockfile and CI installs from it (`--frozen-lockfile`,
`--locked`), so a dependency changes only in a reviewed commit.

A new release is not used until it is seven days old. Most compromised packages
are found and pulled within days of publication, and the delay keeps them out of
this repository while that happens. The package managers enforce it for anything
you add or update: `bunfig.toml` (root), `apps/backend/bunfig.toml`, and
`apps/whatsapp-bridge/bunfig.toml` set Bun's `minimumReleaseAge`;
`apps/desktop/.npmrc` sets pnpm's `minimum-release-age`;
`deploy/railway/.npmrc` sets npm's `min-release-age` (npm 11 or later; `npm ci`
installs the lockfile either way). Versions already in a lockfile still install.

Two ecosystems have no local delay, so check the release date yourself (crates.io,
Maven Central) before adding or bumping a dependency:

- **Cargo**: `registry.global-min-publish-age` needs Cargo 1.100, and the CLI
  and openab toolchains (1.94, 1.99) only warn about it. Cargo can also pull in
  new transitive crates of any age, so check that the crates an update adds to
  `Cargo.lock` are at least seven days old. Once both toolchains move past
  1.100, add the setting to a `.cargo/config.toml` in both projects.
- **Gradle** (`apps/android`): Gradle has no release-age setting and the
  project has no dependency locking.

One deliberate exception has no delay at all: the runtime image's Claude Agent
SDK and Codex CLI (`apps/runtime/image`). `runtime-update-claude-sdk.yml` and
`runtime-update-codex-cli.yml` take each vendor's latest release, with
whatever new transitive packages it brings, so the runtime keeps up with the
agents it runs. They run on demand, and every runtime release pull request
includes the latest SDK and Codex CLI. The reviewer of that pull request is the
gate: read the lockfile diff for new or unexpected packages before approving.

Bun's version lives in `.bun-version` (every CI job reads it) and in
`apps/backend/Dockerfile`; CI fails if they differ, so update both together.

No dependency runs install scripts unless it is listed: `trustedDependencies` is
empty in the Bun projects, which also turns off Bun's built-in allowlist, and
the desktop allows only `pnpm.onlyBuiltDependencies`. Adding an entry needs a
reason in the pull request.

The iOS app's Swift packages (`apps/ios`) are updated in Xcode; pick a release
at least seven days old.

### Security updates

Dependabot security updates are the only automated dependency updater. When an
advisory affects a locked dependency, Dependabot opens a pull request with the
patched version. `.github/dependabot.yml` declares the Bun projects (`/`,
`/apps/backend`, `/apps/whatsapp-bridge`), which Dependabot would otherwise
treat as npm, plus `github-actions` (`/`), and sets
`open-pull-requests-limit: 0` so it opens no routine version updates. Security
updates still cover every project with a supported lockfile; routine version
updates are made by hand.

Dependabot cannot update a dependency that a parent package pins below the
patched version, or a crate in a Cargo workspace member; its run then fails
with `security_update_not_possible` or `dependency_file_not_supported`. Fix
those by hand, by upgrading the parent rather than adding an override where
possible, and override the delay for one command, saying why in the pull
request: `bun update <pkg> --minimum-release-age=0`,
`pnpm update <pkg> --config.minimum-release-age=0` or
`npm update <pkg> --min-release-age=0`. Cargo needs no override.

## Community and support

- **Code of Conduct:** all contributors and maintainers follow
  [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) (Contributor Covenant v2.1).
- **Support & routing:** see [SUPPORT.md](SUPPORT.md) for where to ask usage or
  self-hosting questions
  ([GitHub Discussions](https://github.com/guilherme-vasques-ltda/mexerica-power/discussions)),
  file bugs or feature requests (GitHub Issues), and report vulnerabilities.

## Security

Do not open a pull request for a vulnerability. See [SECURITY.md](SECURITY.md) —
it goes through GitHub's private vulnerability reporting so the fix can land
before the details are public.

## Licence and naming

Contributions are under [Apache-2.0](LICENSE), the same as the rest of the
repository, **except**:

- **`apps/whatsapp-bridge`:** licensed under
  [**GPL-3.0-only**](apps/whatsapp-bridge/LICENSE) because its WhatsApp library
  depends on GPL-3.0 code. **Isolation boundary:** `apps/whatsapp-bridge` runs
  as a separate process that communicates with the server over a local Unix
  socket; never import code from `apps/whatsapp-bridge` into Apache-2.0
  packages (`apps/backend`, `apps/desktop`, etc.).
- **`apps/runtime/openab`:** vendored under [MIT](apps/runtime/openab/LICENSE).

The Mexerica name, logo, mascot, symbol and app icon are trademarks and are
handled separately — see [TRADEMARK.md](TRADEMARK.md). The images in `brand/`
have their own usage rules in [`brand/LICENCA-DA-ARTE.md`](brand/LICENCA-DA-ARTE.md).
In short: fork freely; if you ship it as your own product, rename it and
replace the logo, mascot, symbol and app icon.
