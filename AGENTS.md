<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Repository Instructions

Only what every task needs. Read the rest when you touch it:

- Backend: `apps/backend/CLAUDE.md`. Desktop: `apps/desktop/CLAUDE.md`.
- Any screen or visible text: `DESIGN.md`, then only the `design/` file of the area you change.
- Translation tool, CI runners: "Working Guidelines" in `README.md`.

## How we work

- **Decide and go.** Choose, do it, open the PR and merge it yourself when CI is green. Ask first only about new spending, publishing or production, deleting data for good, sending something in someone's name, new access or keys, and real product choices.
- **Check once, only what changed:** `bun run check:changed --fix`; CI does the rest. `git push` stops on a lint, type or format error; to push anyway, say why: `MEXERICA_SKIP_PUSH_CHECK="reason"`.
- **No cross-review**, no reviewer agent and no security review unless asked.
- **Medium reasoning effort**; lower for mechanical work.
- **Look closer only at what a revert does not undo:** data, keys, money, permissions.
- **Do what was asked, in full.** A connector reads and writes; do not cut it to read-only out of caution.

## How we write code

- **Reuse before you write:** search for what already does it and extend that, inside the existing flow.
- **Simple code:** the least code that works, one job per file and function, nothing for a future need. Delete what you leave unused.
- **Read the source** instead of guessing an API, a name or a result.
- **Documentation goes along:** a change people notice updates its guide in `apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/` in the same PR, and `docs.mexerica.app`. Never edit `openwiki/` by hand.

## What always holds

- **Public repository:** no secret, personal data, private address, price or internal decision anywhere. Vulnerabilities go through `SECURITY.md`.
- **Never print a secret** or a process's environment. If one leaks, tell the maintainer.
- **Back up production before changing it.**
- **App and server work with the other side one version behind.**
- **Every platform that has the feature** (Desktop, iOS, Android, CLI, extension, server), or the PR says which stayed out. New features ship on, with a switch; one that ships off needs a reason and a date in `apps/backend/src/config/off-by-default.json`, or its test fails.
- **Product vocabulary across all apps and languages.** Use Conversations (Conversas) for the destination or list of chats. Use Agent and Agents (Agente and Agentes) for Mexerica assistants, including creation, settings, counts and filters. Translate these terms in each locale. Keep Berga, third-party names, commands, identifiers and protocol keys intact.
- **Mexerica in every screen.** Use a small flat citrus detail in a useful element, such as a leaf in an avatar, a segment in a progress indicator or a tangerine accent in a selected icon. Keep backgrounds plain, avoid 3D and respect reduced motion.
- **Visible text ships in all 21 languages** in the same PR: `node scripts/i18n-check.mjs`.
- **Small difference from upstream:** new code in `mexerica/` folders, no renamed internals, the notice on a changed upstream file.
- **A new `mexerica_*` collection** goes in `apps/backend/src/mexerica/team-data/registry.ts`.
- **No code under AGPL, GPL or PolyForm**, or without a clear licence.
- **Workflows, `.claude/`, licence and trademark files** change only when the maintainer asks.

## Delivery

- Write to people in their language, also between tool calls.
- Changes you did not make are someone else's: stage your files by name, never stash or revert theirs.
- `git commit -s`. PR title like `fix(desktop): …`, template filled in, ready for review.
- "It already failed before" needs proof: `bun run on:main <folder> <command>`.
- Final answer under 100 words: the result, then what was not checked. Claim only what you saw.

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
