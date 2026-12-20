// Original clean-room implementation for Mexerica (MEP-898).
import type { HighlightRange } from '../../../shared/mexerica/message-search.ts'

export type HighlightSegment = {
  text: string
  highlighted: boolean
}

const MAX_QUERY_CHARS = 200
const MAX_TOKENS = 12
const MAX_RANGES = 16

function isCombiningDiacritic(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0xfe20 && code <= 0xfe2f)
  )
}

function foldWithMap(text: string): { folded: string; startMap: number[]; endMap: number[] } {
  let folded = ''
  const startMap: number[] = []
  const endMap: number[] = []

  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0
    const step = cp > 0xffff ? 2 : 1
    const decomposed = text
      .slice(i, i + step)
      .normalize('NFD')
      .toLowerCase()

    for (const ch of decomposed) {
      if (isCombiningDiacritic(ch.charCodeAt(0))) continue
      folded += ch
      startMap.push(i)
      endMap.push(i + step)
    }
    i += step
  }

  return { folded, startMap, endMap }
}

function foldQueryToken(raw: string): string {
  const decomposed = raw.normalize('NFD').toLowerCase()
  let out = ''

  for (let i = 0; i < decomposed.length; i += 1) {
    if (!isCombiningDiacritic(decomposed.charCodeAt(i))) out += decomposed[i]!
  }

  return out
}

function mergeRanges(ranges: readonly HighlightRange[], length: number): HighlightRange[] {
  const valid = ranges
    .map((r) => ({
      start: Math.max(0, Math.min(length, Math.trunc(r.start))),
      end: Math.max(0, Math.min(length, Math.trunc(r.end))),
    }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  if (valid.length <= 1) return valid
  const merged: HighlightRange[] = [{ ...valid[0]! }]

  for (let i = 1; i < valid.length; i += 1) {
    const next = valid[i]!
    const prev = merged[merged.length - 1]!

    if (next.start <= prev.end) {
      if (next.end > prev.end) prev.end = next.end
    } else {
      merged.push({ ...next })
    }
  }

  return merged.slice(0, MAX_RANGES)
}

/** Linear O(N*T) Unicode-folding range finder without RegExp. */
export function findSafeHighlightRanges(text: string, query: string): HighlightRange[] {
  if (!text || !query) return []
  const tokens = query
    .slice(0, MAX_QUERY_CHARS)
    .trim()
    .split(/\s+/)
    .map(foldQueryToken)
    .filter((token) => token.length > 0)
    .slice(0, MAX_TOKENS)

  if (tokens.length === 0) return []
  const { folded, startMap, endMap } = foldWithMap(text)

  if (!folded) return []
  const found: HighlightRange[] = []

  for (const token of [...new Set(tokens)]) {
    let from = 0

    while (found.length < MAX_RANGES * 2) {
      const idx = folded.indexOf(token, from)

      if (idx === -1) break
      found.push({ start: startMap[idx]!, end: endMap[idx + token.length - 1]! })
      from = idx + token.length
    }
  }

  return mergeRanges(found, text.length)
}

export function splitHighlightedSegments(
  text: string,
  ranges?: readonly HighlightRange[],
  fallbackQuery?: string,
): HighlightSegment[] {
  if (!text) return []
  const resolved =
    ranges && ranges.length > 0
      ? mergeRanges(ranges, text.length)
      : fallbackQuery
        ? findSafeHighlightRanges(text, fallbackQuery)
        : []

  if (resolved.length === 0) return [{ text, highlighted: false }]
  const segments: HighlightSegment[] = []
  let cursor = 0

  for (const range of resolved) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), highlighted: false })
    }
    segments.push({ text: text.slice(range.start, range.end), highlighted: true })
    cursor = range.end
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false })
  }

  return segments
}
