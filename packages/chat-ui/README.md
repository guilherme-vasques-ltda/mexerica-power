# `@mexerica/chat-ui`

Single source of truth for Mexerica inline chat UI blocks.

- **Envelope**: `{ v: 1, type, props, fallback? }` with strict validation and UTF-8 size cap (64 KB).
- **Phase 1 block types**: `callout@1`, `info-card@1`, `data-table@1`, `sources@1`.
- **Open registry**: add future block types via `createBlockDefinition` + `createCatalog`.
- **Fallback**: `toMarkdown(block)` produces deterministic Markdown for every type; `fallbackOf(block)` prefers a non-empty `block.fallback` and falls back to `toMarkdown(block)`.
- **JSON Schema**: `packages/chat-ui/schema/catalog.schema.json`, regenerated with `bun run --cwd packages/chat-ui build:schema` (or `node packages/chat-ui/scripts/build-schema.mjs`) and checked in tests.
