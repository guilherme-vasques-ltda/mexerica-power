# `@mexerica/chat-ui`

Single source of truth for Mexerica inline chat UI blocks.

- **Envelope**: `{ v: 1, type, props, fallback? }` with strict validation and UTF-8 size cap (64 KB).
- **Block types**: `callout@1`, `info-card@1`, `data-table@1`, `sources@1`.
- **Reply cards**: `message-draft@1` (text to copy: recipient, subject, body) and `status-list@1` (failed, waiting, done; problems first). Every field is plain text: invisible characters are rejected, and the fallback is always generated and escaped, never the Bot's own (`generatedFallbackOnly`).
- **Open registry**: add future block types via `createBlockDefinition` + `createCatalog`.
- **Fallback**: `toMarkdown(block)` produces deterministic Markdown for every type; `fallbackOf(block)` prefers a non-empty `block.fallback` and falls back to `toMarkdown(block)`.
- **JSON Schema**: `packages/chat-ui/schema/catalog.schema.json`, regenerated with `bun run --cwd packages/chat-ui build:schema` (or `node packages/chat-ui/scripts/build-schema.mjs`) and checked in tests.

Desktop also renders three local drafts. A `task-board@1` has two to four named stages with up to twenty tasks in total. A `layout-plan@1` has two to twelve places in reading order. A `quantity-estimate@1` uses a known unit price, quantity, units shared and a reserve percentage. These blocks generate their own Markdown from validated starting values. Edits stay local to the mounted reply.
