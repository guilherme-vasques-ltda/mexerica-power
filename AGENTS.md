<!-- Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE. -->

# Repository Instructions

Read the "Working Guidelines" section of `README.md` before changing code. It is the single source of repository rules.

## Design system

Every agent that touches UI on any surface (Desktop, iOS, Android, CLI, Chrome extension, server pages, emails) reads [`DESIGN.md`](DESIGN.md) first and follows it: tokens, components, states, copy and i18n, accessibility, light and dark, icons and the anti-slop list.

- Any change to visuals, a token, a component, a screen pattern or UI copy rules updates `DESIGN.md` in the same PR. If a token changes, run `node design/gerar-tokens.mjs` and commit `design/tokens.json`.
- Fill in the UI review checklist from `DESIGN.md` (section 13) in the PR description.
- `design/inventario.md` lists the known inconsistencies; a PR that fixes one removes it from the list.

## Localization / i18n (all 21 languages)

Every new feature, UI string, error message, notification, email, or user-facing documentation change **must** include complete translations in **all 21 supported languages** across every affected surface (Desktop, iOS, Android, Chrome extension, CLI, Backend, and Mintlify `docs.mexerica.app` — noting `ur`/`gn` Mintlify platform schema support where applicable):

- **Existing (10):** `en`, `pt-BR`, `es`, `fr`, `id`, `ja`, `ko`, `th`, `zh-CN`/`zh-Hans`, `zh-TW`/`zh-Hant`
- **Additional (11):** `hi`, `pt-PT`, `it`, `bn`, `ru`, `ur` (RTL), `gn`, `es-AR`, `de`, `pl`, `uk`

Rules for all translations:

- **Plain, natural native language:** write simple, everyday language that is easy to understand for non-technical readers in each native language. Avoid unnecessary technical jargon.
- **Do-not-translate AI/product glossary:** keep natural AI and product terms in English/original (`Skills`, `MCP`, `API`, `CLI`, `prompt`, `token`, `webhook`, `OAuth`, `SDK`, `URL`, `Bot`, `Berga`, `Mexerica`, and proper model/brand names). Translate only the surrounding text naturally.
- **Forbidden product terms:** never output `"Mexerica Engine"`, `"runtime"`, `"harness"`, or bare `"Agent"` in user-facing copy in any language. Use the locale equivalent of "AI" (or "engine" where grammar requires it, per `DESIGN.md` §7.3) and `"Bot"`.
- **RTL support (`ur`):** Urdu requires right-to-left layout (`dir="rtl"` on Desktop, Chrome extension, and HTML server pages; logical CSS properties and native RTL handling on iOS/Android).
- **Placeholders and syntax:** preserve `{var}`, `{{var}}`, `%@`, `%1$s`, `%d`, HTML/JSX/MDX tags, frontmatter, URLs, and code blocks verbatim.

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
