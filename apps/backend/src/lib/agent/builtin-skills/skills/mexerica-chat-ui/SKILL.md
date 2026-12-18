---
name: mexerica-chat-ui
description: "Render structured inline UI blocks (cards, callouts, tables, sources) with render_ui."
---

# Structured inline UI blocks in Mexerica

Use `render_ui` (when available for the current client) or a ```` ```mexerica-ui ```` code fence to show rich, validated blocks inline in chat replies, channels, and messages backed by Mexerica Plugins.

## When to use

- **`info-card`**: compact summary with 1–6 KPI numbers, optional unit, delta arrow (`up|down|flat`), source, and date.
- **`callout`**: highlighted note (`note|tip|important|warning|caution|success`) with optional title, short Markdown body (≤ 500 chars), and optional link.
- **`data-table`**: structured table with typed columns (`text|number|currency|percent|date|link`) and up to 500 rows × 20 columns that the reader can sort, filter, paginate, and export.
- **`sources`**: numbered citation strip (`items` 1–20) with titles, domains/URLs, or file references (`fileRef: { name, page }`) paired with `[1]` markers in prose.

Do not use `render_ui` for short plain-text answers (write normal Markdown) or for charts (use `render_chart`).

## Envelope contract

Both `render_ui` and ```` ```mexerica-ui ```` use the same strict JSON envelope:

```json
{
  "v": 1,
  "type": "info-card",
  "props": {
    "title": "Weekly orders",
    "stats": [
      { "label": "Orders", "value": 1240, "delta": { "value": "12%", "direction": "up", "good": "up" } }
    ]
  },
  "fallback": "**Weekly orders**\n\n- Orders: 1240 (▲ 12%)"
}
```

## Rules and limits

- Only emit block types offered in `render_ui`'s schema for the active client.
- Always include a concise, readable Markdown `fallback` (≤ 8,000 chars); if omitted, the server generates one automatically.
- At most **10 UI blocks per message** and **64 KB** per block JSON.
- URLs must use `https:` or `mailto:` with no embedded credentials (`javascript:`, `data:`, and `http:` are rejected).
- Never include extra undocumented keys; the server validates strictly before saving.
