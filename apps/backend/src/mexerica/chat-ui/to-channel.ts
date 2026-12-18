import { CATALOG_IDS } from '@mexerica/chat-ui'

import { renderUiBlock } from './render-ui-tool'
import { FENCE, isRenderUi, ownFallback, parseJson, record, toolName } from './stored-ui-blocks'

/** A block's text in a chat app (WhatsApp, Telegram, Discord, LINE, Slack): short, with a pointer to the full block. */
export const CHANNEL_BLOCK_MAX_CHARS = 1_000
const SEE_IN_APP = '… (open the app to see all of it)'
const OPEN_FENCE = /(^|\n)(`{3,}|~{3,})mexerica-ui[ \t]*(\r?\n[\s\S]*)?$/u

function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - SEE_IN_APP.length)
  const lastBreak = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '))

  return `${(lastBreak > cut.length / 2 ? cut.slice(0, lastBreak) : cut).trimEnd()}${SEE_IN_APP}`
}

/**
 * A block as text where no block is drawn (MEP-1096): the catalog's Markdown for a valid block,
 * else the Bot's own fallback, else nothing. Never the block's JSON.
 */
export function blockText(value: unknown, max?: number): string {
  const valid = renderUiBlock(value, CATALOG_IDS)
  const text = (valid.ok ? valid.block.fallback : ownFallback(value)) ?? ''

  return max === undefined ? text.trim() : shorten(text.trim(), max)
}

/**
 * A Bot's text for a destination that draws no blocks: each `mexerica-ui` fence becomes its text,
 * and a fence still being written is left out until it closes.
 */
export function blocksToText(text: string, max?: number): string {
  if (!text.includes('mexerica-ui')) return text

  return text
    .replace(FENCE, (_whole, _fence: string, body: string) => blockText(parseJson(body), max))
    .replace(OPEN_FENCE, '$1')
    .replace(/\n{3,}/gu, '\n\n')
}

/** A `render_ui` tool part's text for such a destination; null for any other part. */
export function uiPartText(part: unknown, max?: number): string | null {
  const row = record(part)

  if (!row || !isRenderUi(toolName(row))) return null
  const { label: _label, ...output } = record(row.output) ?? {}

  return blockText(output, max)
}
