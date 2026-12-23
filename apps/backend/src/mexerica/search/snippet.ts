// Original clean-room implementation for Mexerica (MEP-898).
import type { HighlightRange } from './types'

const DEFAULT_SNIPPET_LENGTH = 180
const MAX_RANGES = 16

/** What separates the pages of a file's stored text. */
export const PAGE_BREAK = '\f'

const COMBINING = /[\u0300-\u036f]|[\u1ab0-\u1aff]|[\ufe20-\ufe2f]/gu

function isControlChar(code: number): boolean {
  return (code >= 0 && code <= 0x1f) || (code >= 0x7f && code <= 0x9f)
}

function isWhitespaceCode(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    code === 0x0b ||
    code === 0x0c
  )
}

function isCombiningDiacritic(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0xfe20 && code <= 0xfe2f)
  )
}

export function normalizePlainText(raw: string): string {
  let out = ''
  let pendingSpace = false

  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)

    if (isWhitespaceCode(code) || isControlChar(code)) {
      if (out.length > 0) pendingSpace = true
      continue
    }
    if (pendingSpace) {
      out += ' '
      pendingSpace = false
    }
    out += raw.charAt(i)
  }

  return out
}

export function foldTextWithMap(text: string): {
  folded: string
  startMap: number[]
  endMap: number[]
} {
  let folded = ''
  const startMap: number[] = []
  const endMap: number[] = []

  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0
    const step = cp > 0xffff ? 2 : 1
    const rawSlice = text.slice(i, i + step)
    const decomposed = rawSlice.normalize('NFD').toLowerCase()

    for (const ch of decomposed) {
      const code = ch.charCodeAt(0)

      if (isCombiningDiacritic(code)) continue
      folded += ch
      startMap.push(i)
      endMap.push(i + step)
    }

    i += step
  }

  return { folded, startMap, endMap }
}

function foldToken(token: string): string {
  return token.normalize('NFD').toLowerCase().replace(COMBINING, '')
}

function mergeRanges(ranges: HighlightRange[]): HighlightRange[] {
  if (ranges.length <= 1) return ranges
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)
  const first = sorted[0]

  if (!first) return []
  const merged: HighlightRange[] = [{ ...first }]

  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i]
    const prev = merged[merged.length - 1]

    if (!next || !prev) continue
    if (next.start <= prev.end) {
      if (next.end > prev.end) prev.end = next.end
    } else {
      merged.push({ ...next })
    }
  }

  return merged
}

export function findLinearMatchRanges(
  text: string,
  tokens: readonly string[],
  maxRanges = MAX_RANGES,
): HighlightRange[] {
  if (!text || tokens.length === 0) return []
  const { folded, startMap, endMap } = foldTextWithMap(text)

  if (!folded) return []
  const foldedTokens = [...new Set(tokens.map(foldToken).filter((t) => t.length > 0))]
  const rawRanges: HighlightRange[] = []

  for (const token of foldedTokens) {
    let from = 0

    while (rawRanges.length < maxRanges * 2) {
      const idx = folded.indexOf(token, from)

      if (idx === -1) break
      const start = startMap[idx]
      const end = endMap[idx + token.length - 1]

      if (start !== undefined && end !== undefined) rawRanges.push({ start, end })
      from = idx + token.length
    }
  }

  return mergeRanges(rawRanges).slice(0, maxRanges)
}

export function textHasAnyToken(text: string, tokens: readonly string[]): boolean {
  if (!text || tokens.length === 0) return false

  return countTokens(foldToken(text), tokens) > 0
}

const wordsOf = (text: string) =>
  foldToken(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Whole words only, as Mongo's text search matches them. */
export function textHasAnyWord(text: string, tokens: readonly string[]): boolean {
  const words = new Set(wordsOf(text))

  return tokens.flatMap(wordsOf).some((word) => words.has(word))
}

function countTokens(folded: string, tokens: readonly string[]): number {
  return tokens.filter((token) => {
    const foldedToken = foldToken(token)

    return foldedToken.length > 0 && folded.includes(foldedToken)
  }).length
}

/** The page with most of the words searched, the first of them on a tie; pages end in a form feed. */
export function bestPage(
  text: string,
  tokens: readonly string[],
): { page: number; text: string } | null {
  let best: { page: number; text: string } | null = null
  let most = 0

  for (const [index, page] of text.split(PAGE_BREAK).entries()) {
    const found = countTokens(foldToken(page), tokens)

    if (found > most) {
      most = found
      best = { page: index + 1, text: page }
    }
  }

  return best
}

export function buildSafeSnippet(
  rawText: string,
  tokens: readonly string[],
  maxLength = DEFAULT_SNIPPET_LENGTH,
): { snippet: string; matchRanges: HighlightRange[] } {
  const clean = normalizePlainText(rawText)

  if (!clean) return { snippet: '', matchRanges: [] }

  const allRanges = findLinearMatchRanges(clean, tokens)

  if (clean.length <= maxLength) {
    return { snippet: clean, matchRanges: allRanges }
  }

  const anchor = allRanges[0]

  if (!anchor) {
    return { snippet: `${clean.slice(0, maxLength - 1)}…`, matchRanges: [] }
  }

  const lead = Math.max(24, Math.floor(maxLength / 3))
  let windowStart = Math.max(0, anchor.start - lead)
  let windowEnd = Math.min(clean.length, windowStart + maxLength)

  if (windowEnd - windowStart < maxLength) {
    windowStart = Math.max(0, windowEnd - maxLength)
  }

  const hasPrefix = windowStart > 0
  const hasSuffix = windowEnd < clean.length
  const prefix = hasPrefix ? '…' : ''
  const suffix = hasSuffix ? '…' : ''
  const innerBudget = Math.max(1, maxLength - prefix.length - suffix.length)

  if (windowEnd - windowStart > innerBudget) {
    if (!hasSuffix) windowStart = Math.max(0, windowEnd - innerBudget)
    else windowEnd = Math.min(clean.length, windowStart + innerBudget)
  }

  const body = clean.slice(windowStart, windowEnd)
  const snippet = `${prefix}${body}${suffix}`
  const shift = prefix.length - windowStart
  const matchRanges = allRanges
    .map((range) => ({
      start: Math.max(prefix.length, range.start + shift),
      end: Math.min(prefix.length + body.length, range.end + shift),
    }))
    .filter((range) => range.end > range.start)

  return { snippet, matchRanges }
}
