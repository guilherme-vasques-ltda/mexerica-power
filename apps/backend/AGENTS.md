# Backend rules

What CI fails on most and `check:changed` cannot fix for you.

- **300 lines per file**, blank lines and comments included (tests exempt). Check `wc -l` first and move a cohesive part to a new file beside it.
- **New route:** add it to `src/routes/route-access.json` with the role its gate enforces.
- **Env vars** are read only in `src/config/`, through `src/config/env.ts`, and listed in `.env.example` (see [README](README.md#environment-variables-and-config-sync)). A new `bool('FLAG', …)` also goes in `deploy/mexerica/docker-compose.override.yml` and `deploy/mexerica/env.exemplo`, and one that starts `false` goes in `src/config/off-by-default.json` with a reason and a date, or in its `kept` with a reason once the maintainer decides it stays off.
- **Layers:** a router under `src/mexerica/` does not import `@/middleware/*` or `@/routes/*`. Take `TeamAuthVariables` from `@/lib/identity/request-variables`, receive the role gate as an argument, and mount it in `src/routes/teams.ts`: `teamScoped.route('/x', createXRoutes(requireTeamRole('ADMINISTRATOR')))`. Ceilings in `scripts/layer-imports.baseline.json` only go down.
- **A collection that stores a conversation id** is also cleaned when a Bot is deleted.
- **User guides** never show internal ids (`nuphos-*`, `mcp__*`) and say when a feature is behind a flag. A new guide also goes in `SKILL.md`, `core-berga.md` and `docs-tool.ts`.
- **Approvals:** a change to a card, a request or a rule about who is asked runs `bun run check:approvals` at the root. A new way to hide or skip one goes in `apps/backend/src/mexerica/approval-cases/`.
