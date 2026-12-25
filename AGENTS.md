<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Repository Instructions

Read the "Working Guidelines" section of `README.md` before changing code. It is the single source of repository rules.

## How we work

We are a small team. Speed and low cost matter more than perfection, and most mistakes are fixed by reverting a small PR.

- **Decide and go.** Pick the simplest option that does the job, do it, and say afterwards what you chose. Ask first only about new spending, publishing or production, deleting data for good, sending something outside in someone's name, new access or keys, and real product choices. Put every question in one message.
- **Check once, and only what changed.** Read your own diff, run `bun run check:changed --fix`, let CI do the rest. No full suites, repeated rounds, benchmarks or proof on every platform unless asked, or unless CI does not cover the part you changed.
- **No cross-review by default.** Do not start a reviewer agent, a second model, a security review or a review skill unless the person asks for it in that task.
- **Medium reasoning effort by default**, for planning, coding and checking. Go higher only when the person asks, lower for mechanical work. No subagents for a small task.
- **Look closer only at what a revert does not undo:** deleting or migrating data, exposing a key or personal data, charging money, letting someone past a permission. Check that point in the same pass and name it in the PR. Small doubts are one line in the PR, not a new round.
- **Do not narrow what was asked out of caution.** A connector reads and writes whatever the official service offers, through the permissions and approval cards the app already has. Read-only is for a service that offers nothing more, or when the person asks for it.
- **It broke after the merge?** Revert or send a small fix.

## How we write code

Simple code comes first. When two solutions work, take the one with less code and fewer parts.

- **Reuse before you write.** Search for a component, helper, route or pattern that already does it, and extend that one. Say in the PR what you reused, or that nothing fit.
- **See where it fits.** Before adding, know which part of the system owns this, what calls it and what it affects. A new piece plugs into the existing flow, never a parallel one.
- **KISS.** No layer, option, abstraction or dependency for a need nobody has yet. Delete what your change leaves unused.
- **Single responsibility and SOLID.** Each file, function and component does one thing, with a clear name. Split when it gains a second reason to change, not to follow a pattern.
- **Working with AI.** Read the code before changing it, keep the change small and on one subject, and check against the source instead of guessing an API, a name or a result.
- **Documentation goes with the change.** Update the bundled guide in the same PR, `docs.mexerica.app` (Mintlify) when a user notices the change, and the team's project notes when a decision was made and you have access to them.

## What always holds

- **This repository is public.** No secrets, personal data, private addresses, prices or internal decisions in code, commits, PRs, comments or logs. A vulnerability goes through `SECURITY.md`, never through an issue or PR.
- **Back up production before changing it**, and know how to go back.
- **New features ship on and visible**, with a switch to turn them off. If one is not ready, the PR waits instead of shipping it hidden.
- **App and server update at different times.** A change to what they exchange keeps working with the other side one version behind.
- **Cover the platforms the feature exists on** (Desktop, iOS, Android, CLI, extension, server), or say in the PR which one stayed out and why.
- **Keep the difference from the upstream project small.** New code goes in the `mexerica/` folders; do not rename internals. A changed upstream file carries the modification notice, and `LICENSE` and `NOTICE` stay.
- **A new `mexerica_*` collection** gets its entry in `apps/backend/src/mexerica/team-data/registry.ts` in the same PR. If it stores a conversation id, deleting a Bot covers it too.
- **Never print a secret** in a command's output or list a process's environment; compare a hash or the length. If part of one leaks, treat it as compromised and tell the maintainer.
- **Never copy code** under AGPL, GPL or PolyForm, or without a clear licence.
- **Workflows, `.claude/`, licence and trademark files** change only when the maintainer asked for it.

## Working with the person

- **Write in the language they wrote in, every time you write**, also in the one-line notes between tool calls. To someone writing in Portuguese, "Agora a rota e a tabela de acesso." is right and "Now add the route." is wrong, even with English code and guides all around you. Commit and PR titles follow the repository's convention.
- **Finish the whole order.** An order to change the code ends with a pushed branch and an open PR, without asking in between. A report in the middle is a step, not your answer: continue in the same turn. A piece of work handed to you is yours to the end: you decide whether it is ready, and merge your own PR when CI is green, without stopping for permission. Leave it open only when it touches a question from "Decide and go" or a file from the last item of "What always holds", or when the person said to wait. Publishing a version or changing production always needs their word.
- **Uncommitted changes you did not make are someone else's.** Never stage, revert, stash or format them. Stage your files by name, never `git add -A` or `commit -a`, and mention what you left out.
- **Before committing work that was already in the tree**, run `bun run check:changed` on it like on your own.
- **Commits:** `git commit -s`, always.
- **Pull requests:** read `.github/pull_request_template.md` and fill in every heading and checklist item (`n/a` is an answer). Keep it short. A screen change adds one line saying `DESIGN.md` §13 was followed and what was left out. Open it ready for review, not as a draft.
- **Final answer:** under 100 words. The result first, then one line naming each check that did not run or did not finish: lint, typecheck, the rest of the suite, a screen nobody opened. Claim only what a command showed you after your last edit. Skip the file-by-file list; the diff has it.

## Before you call it done

Run `bun run check:changed --fix` from the repository root. It lints, formats, and runs only the guards your change can break and the tests that import the changed files, in about a minute, and it is what CI will run on those files. CI fails most often on these, and nothing else warns you:

- **300 lines per file, blank lines and comments included** (`max-lines`, tests exempt). Many files sit at 295 to 300 already: check `wc -l` before you add to one, and move a cohesive part to a new file beside it instead of squeezing lines.
- **Blank line** after a block of `const`/`let` and before every `return`.
- **New route:** add it to `apps/backend/src/routes/route-access.json` with the role its gate enforces.
- **New `bool('FLAG', …)`:** also in `apps/backend/.env.example`, `deploy/mexerica/docker-compose.override.yml` and `deploy/mexerica/env.exemplo`.
- **Locale files:** all 21 languages, keys sorted (`node apps/desktop/scripts/sort-locales.mjs`).
- **Layer ceilings** in `scripts/layer-imports.baseline.json` only go down; never raise one.
  - Backend: a router under `src/mexerica/` does not import `@/middleware/*` or `@/routes/*`. Take `TeamAuthVariables` from `@/lib/identity/request-variables`, receive the role gate as an argument, and mount it in `src/routes/teams.ts`: `teamScoped.route('/x', createXRoutes(requireTeamRole('ADMINISTRATOR')))`.
  - Desktop: `electron/` does not import from `src/`. A type both use lives in `apps/desktop/shared/`.
- **User-facing change** (a button, label, limit or flag a person notices): update the matching guide in `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/` too, however small the change.

Desktop has two test runners. `*.test.tsx` uses `bun:test`, one file per process (`bun test src/x/Y.test.tsx`); a whole folder at once fails for reasons that are not yours. `*.test.ts` uses `node:test` and cannot import `bun:test`. A new import in a component breaks every test that mocks that module without the new name: `check:changed` runs those.

**"It already failed before" needs a run without your change.** `bun run on:main <folder> <command…>` runs any command on untouched `main` in a throwaway checkout, for example `bun run on:main apps/backend bun test src/x.test.ts`. `git stash` leaves your new files in place, so it proves nothing. Without that run, say the test fails and that you do not know since when.

If a check could not run (memory, time, missing service), say so. Do not read a result through `| tail` or `| grep` alone: the pipe hides the exit code.

## Desktop screens that load data

- Loading, failed and empty are three different states. A failed read says it could not load and offers a retry; it never falls through to the empty text or to nothing.
- Urdu reads right to left: use `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`/`text-end`, never the left/right forms.
- Font sizes come from the scale in `DESIGN.md` §3; do not invent one.

## Design system

Every agent that touches UI on any surface (Desktop, iOS, Android, CLI, Chrome extension, server pages, emails) reads [`DESIGN.md`](DESIGN.md) first and follows it: tokens, components, states, copy and i18n, accessibility, light and dark, icons and the anti-slop list.

- Any change to visuals, a token, a component, a screen pattern or UI copy rules updates `DESIGN.md` in the same PR. If a token changes, run `node design/gerar-tokens.mjs` and commit `design/tokens.json`.
- Go through the checklist in `DESIGN.md` section 13 yourself. The PR only names the items you did not meet.
- `design/inventario.md` lists the known inconsistencies; a PR that fixes one removes it from the list.

## Localization (21 languages)

Every text a person sees ships in all 21 languages in the same PR. Run `node scripts/i18n-check.mjs` before opening the PR; the rules are in the "Localization (i18n)" part of `README.md` and in `DESIGN.md` §7.3 and §7.4.

## Product documentation (OpenWiki + User docs & Berga skills)

Mexerica keeps two documentation layers always up to date:

- **OpenWiki (`openwiki/`):** generated technical reference for engineering and coding agents. Do not hand-edit `openwiki/`; keep source code/docs accurate so OpenWiki regenerates cleanly (`scripts/mexerica/openwiki.mjs`).
- **User & Bot product manual (`apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md` and `docs.mexerica.app`):** plain-language documentation for end users, Berga (`mexerica_docs`), and all Bots.
  - Any PR that adds, changes, renames, adjusts limits, or changes feature flags of a user-facing capability **must update the matching file in `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/*.md` in the same PR** (and update `SKILL.md`, `core-berga.md`, and `docs-tool.ts` if adding a new doc).
  - Never leak internal IDs (`nuphos-*`, `mcp__*`) into user-facing guides, and clearly note when a feature is gated behind a flag or coming soon.
  - Note in the PR description whether `docs.mexerica.app` (`guilherme-vasques-ltda/docs`) needs a matching user-guide update across all 21 supported languages (noting `ur`/`gn` Mintlify platform schema status where applicable).

<!-- OPENWIKI:START -->

## OpenWiki

This repository has a generated `openwiki/` evidence index. It is optional just-in-time context, not required startup reading.

- Do not enumerate, preload, or search wikis at task start. Use retrieval when the user asks for it, when unfamiliar architecture or dependency behavior materially affects the task, or when source inspection leaves an important uncertainty. Stop once the question is grounded.
- When those conditions apply and OpenWiki retrieval tools are available, use `openwiki_search` for just-in-time context and `openwiki_read` for the relevant complete sections. If search returns `workspace_required`, ask which listed workspace to use and retry with its ID.
- Use `openwiki_list_workspaces` or `openwiki_list_wikis` when workspace membership itself needs to be discovered.
- If the retrieval tools are unavailable, read `openwiki/quickstart.md` and follow its links to the relevant pages.
- Treat source code and tests as authoritative. A brief's unknowns and review items are verification gaps, not automatic requirements.
- Prefer the narrowest quiet validation that proves the changed behavior. Preserve complete failure output.

Use the repository's documented maintenance process to refresh generated pages after source changes. Check its configuration and completed runs before relying on automatic updates. Do not hand-edit generated OpenWiki pages unless explicitly asked; prefer updating source code/docs and letting OpenWiki regenerate.

<!-- OPENWIKI:END -->
