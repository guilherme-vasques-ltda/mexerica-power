import {
  CATALOG_IDS,
  MAX_BLOCKS_PER_MESSAGE,
  MAX_FALLBACK_LENGTH,
  fallbackOf,
  parseBlock,
} from '@mexerica/chat-ui'

import { evidenceDigest, knownEvidenceDigests } from './evidence-registry'
import { RENDER_UI_TOOL, renderUiBlock } from './render-ui-tool'

export const FENCE = /^(`{3,}|~{3,})mexerica-ui[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gmu

export const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

export function toolName(part: Record<string, unknown>): string | null {
  if (typeof part.toolName === 'string') return part.toolName
  if (typeof part.type === 'string' && part.type.startsWith('tool-')) return part.type.slice(5)

  return null
}

export const isRenderUi = (name: string | null) =>
  name === RENDER_UI_TOOL || (name?.endsWith(`__${RENDER_UI_TOOL}`) ?? false)

/** What the Bot wrote as its own fallback, when the block cannot be kept. */
export function ownFallback(value: unknown): string | null {
  const fallback = record(value)?.fallback

  return typeof fallback === 'string' && fallback.trim() !== ''
    ? fallback.slice(0, MAX_FALLBACK_LENGTH)
    : null
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

export function isEvidenceCheck(value: unknown): boolean {
  return record(value)?.type === 'evidence-check'
}

/**
 * The blocks of a Bot message as they are stored (MEP-1090): each `mexerica-ui` fence and
 * `render_ui` result is validated against the catalog and keeps a filled fallback; an invalid one,
 * or any past the per-message limit, is stored as its Markdown fallback instead (or as a plain
 * code block when there is none), so no client ever reads a broken block.
 */
export function withStoredUiBlocks(
  parts: unknown[],
  role = 'assistant',
  drawnHere: (output: unknown) => boolean = () => false,
): unknown[] {
  if (role !== 'assistant') return parts
  let kept = 0
  const keep = (value: unknown, fromFence = false) => {
    if (kept >= MAX_BLOCKS_PER_MESSAGE) return null
    // Raw fences bypass render_ui's live turn ledger: never store an evidence-check fence as a
    // live block, and never trust its model-supplied fallback.
    if (fromFence && isEvidenceCheck(value)) {
      return { ok: false as const, reason: 'evidence-check requires render_ui' }
    }
    const checked = renderUiBlock(value, CATALOG_IDS, fromFence ? { turnSources: [] } : {})

    if (checked.ok) kept += 1

    return checked
  }

  return parts.map((part) => {
    const row = record(part)

    if (!row) return part
    if (row.type === 'text' && typeof row.text === 'string' && row.text.includes('mexerica-ui')) {
      const text = row.text.replace(FENCE, (_whole, fence: string, body: string) => {
        const value = parseJson(body)
        const checked = keep(value, true)

        if (checked?.ok) return `${fence}mexerica-ui\n${JSON.stringify(checked.block)}\n${fence}`
        if (isEvidenceCheck(value)) {
          return '> [!WARNING] Conferência de fontes não validada nesta conversa.'
        }
        if (checked === null) {
          const valid = renderUiBlock(value, CATALOG_IDS, { turnSources: [] })

          if (valid.ok) return valid.block.fallback
        }

        return ownFallback(value) ?? `${fence}json\n${body}\n${fence}`
      })

      return text === row.text ? part : { ...row, text }
    }
    if (!isRenderUi(toolName(row)) || row.output === undefined) return part
    const { label: _label, ...output } = record(row.output) ?? {}

    if (isEvidenceCheck(output)) {
      const parsed = parseBlock(output, { allowedIds: CATALOG_IDS })

      if (!parsed.ok || kept >= MAX_BLOCKS_PER_MESSAGE || !drawnHere(output)) {
        return { ...row, output: null }
      }
      kept += 1
      const fallback = fallbackOf(parsed.block).slice(0, MAX_FALLBACK_LENGTH)

      return { ...row, output: { ...parsed.block, fallback } }
    }
    const checked = keep(output)

    if (checked?.ok) return { ...row, output: checked.block }
    const valid = renderUiBlock(output, CATALOG_IDS)
    const text = valid.ok
      ? valid.block.fallback
      : isEvidenceCheck(output)
        ? null
        : ownFallback(output)

    return text === null ? { ...row, output: null } : { type: 'text', text }
  })
}

const renderUiOutputs = (parts: readonly unknown[]) =>
  parts.flatMap((part) => {
    const row = record(part)

    if (!row || !isRenderUi(toolName(row))) return []
    const { label: _label, ...output } = record(row.output) ?? {}

    return isEvidenceCheck(output) ? [output] : []
  })

/**
 * `withStoredUiBlocks` for a transcript write: an `evidence-check` block is kept only when
 * `render_ui` drew it in this conversation, or when it is the block already stored there.
 */
export async function withVerifiedUiBlocks(
  parts: unknown[],
  role: string,
  scope: { sessionId: string; storedParts: readonly unknown[] },
): Promise<unknown[]> {
  if (role !== 'assistant') return parts
  const digest = (output: unknown) => evidenceDigest(scope.sessionId, output)
  const incoming = renderUiOutputs(parts).flatMap((output) => digest(output) ?? [])

  if (incoming.length === 0) return withStoredUiBlocks(parts, role)
  const stored = new Set(renderUiOutputs(scope.storedParts).flatMap((o) => digest(o) ?? []))
  const drawn = await knownEvidenceDigests(incoming.filter((d) => !stored.has(d)))

  return withStoredUiBlocks(parts, role, (output) => {
    const key = digest(output)

    return key !== null && (stored.has(key) || drawn.has(key))
  })
}
