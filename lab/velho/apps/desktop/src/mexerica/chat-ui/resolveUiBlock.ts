import { fallbackOf, MAX_FALLBACK_LENGTH, parseBlock } from '@mexerica/chat-ui'

import { DESKTOP_UI_CATALOG } from '../../../shared/mexerica/chat-ui-catalog.ts'

import type { ChatUiBlock, ChatUiCatalogId } from '@mexerica/chat-ui'

export type ResolvedUiBlock =
  { kind: 'block'; block: ChatUiBlock } | { kind: 'fallback'; markdown: string } | { kind: 'none' }

const ownFallback = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const fallback = (value as { fallback?: unknown }).fallback

  return typeof fallback === 'string' && fallback.trim() !== '' ? fallback : null
}

const capped = (markdown: string): string => markdown.slice(0, MAX_FALLBACK_LENGTH)

/**
 * What the app shows for a block (MEP-1092): it is validated again here, and only the blocks this
 * app draws are drawn. Any other valid block, or an invalid one with a fallback, shows its Markdown.
 */
export function resolveUiBlock(
  value: unknown,
  drawnIds: readonly ChatUiCatalogId[] = DESKTOP_UI_CATALOG,
): ResolvedUiBlock {
  const drawn = parseBlock(value, { allowedIds: drawnIds })

  if (drawn.ok) return { kind: 'block', block: drawn.block }
  const known = parseBlock(value)

  if (known.ok) return { kind: 'fallback', markdown: capped(fallbackOf(known.block)) }
  const markdown = ownFallback(value)

  return markdown ? { kind: 'fallback', markdown: capped(markdown) } : { kind: 'none' }
}

/** A `mexerica-ui` fence's body, as the value `resolveUiBlock` reads. */
export function parseUiFence(code: string): unknown {
  try {
    return JSON.parse(code) as unknown
  } catch {
    return undefined
  }
}
