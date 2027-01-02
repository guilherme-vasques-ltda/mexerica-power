import { nonnegative } from './responses-attachment-bytes.ts'

import type { Selection } from './responses-attachment-bytes.ts'

type Reference =
  | { kind: 'pdf'; page: number; excerpt: string }
  | { kind: 'audio'; startMs: number; endMs: number; excerpt: string }

const citation =
  /["“«]([^"”»\r\n]{1,300})["”»]\s*\[(\d{1,2}), (?:p\. (\d{1,8})|(\d{1,8})-(\d{1,8}) ms)\]/gu

export function attachmentReferences(history: unknown[]) {
  const last = history.at(-1) as { role?: unknown; content?: unknown } | undefined

  if (last?.role !== 'assistant' || !Array.isArray(last.content)) return []
  const content: unknown[] = last.content
  const text = content
    .map((value) => {
      const part = value as { type?: unknown; text?: unknown } | null

      return part?.type === 'text' && typeof part.text === 'string'
        ? part.text.slice(0, 20_000)
        : ''
    })
    .join('\n')
    .slice(0, 20_000)

  return Array.from(text.matchAll(citation), ([, excerpt, ordinal, page, start, end]) =>
    page
      ? { attachment: Number(ordinal), kind: 'pdf', page: Number(page), excerpt }
      : {
          attachment: Number(ordinal),
          kind: 'audio',
          startMs: Number(start),
          endMs: Number(end),
          excerpt,
        },
  )
}

function modelReferences(selections: readonly Selection[], raw: unknown) {
  const references = selections.map((): Reference[] => [])
  const entries: unknown[] = Array.isArray(raw) ? raw.slice(0, 64) : []

  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const { attachment, kind, excerpt, page, startMs, endMs } = item as Record<string, unknown>

    if (!nonnegative(attachment) || typeof excerpt !== 'string' || excerpt.length > 300) continue
    const text = excerpt.trim()
    const index = attachment - 1
    const range = selections[index]?.range

    if (!text || !range || kind !== range.kind) continue
    if (range.kind === 'pdf') {
      if (!nonnegative(page) || page === 0 || page > range.lastPage - range.firstPage + 1) continue
      references[index]?.push({ kind: 'pdf', page: range.firstPage + page - 1, excerpt: text })
    } else if (
      range.kind === 'audio' &&
      nonnegative(startMs) &&
      nonnegative(endMs) &&
      startMs < endMs &&
      endMs <= range.endMs - range.startMs
    ) {
      references[index]?.push({
        kind: 'audio',
        startMs: range.startMs + startMs,
        endMs: range.startMs + endMs,
        excerpt: text,
      })
    }
  }

  return references
}

export function attachmentCoverage(selections: readonly Selection[], reported: unknown) {
  const references = modelReferences(selections, reported)

  return selections.map(({ id, range }, index) => {
    const fullSourceSent =
      range.kind === 'pdf'
        ? range.firstPage === 1 && range.lastPage === range.pageCount
        : range.kind === 'audio' && range.startMs === 0 && range.endMs === range.durationMs

    return {
      id,
      submitted: { ...range },
      status: fullSourceSent ? ('unknown' as const) : ('partial' as const),
      evidence: references[index] ?? [],
    }
  })
}
