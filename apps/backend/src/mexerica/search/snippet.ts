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

    if (cp <= 0x7f) {
      folded += cp >= 65 && cp <= 90 ? String.fromCharCode(cp + 32) : text.charAt(i)
      startMap.push(i)
      endMap.push(i + 1)
      i++
      continue
    }
    const step = cp > 0xffff ? 2 : 1

    const token = foldToken(text.slice(i, i + step))

    folded += token
    // One entry per UTF-16 unit, as `indexOf` counts them.
    startMap.push(...Array<number>(token.length).fill(i))
    endMap.push(...Array<number>(token.length).fill(i + step))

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

export function findLinearMatchRanges(text: string, tokens: readonly string[]): HighlightRange[] {
  if (!text || tokens.length === 0) return []
  const { folded, startMap, endMap } = foldTextWithMap(text)

  if (!folded) return []
  const foldedTokens = [...new Set(tokens.map(foldToken).filter((t) => t.length > 0))]
  const rawRanges: HighlightRange[] = []

  for (const token of foldedTokens) {
    let from = 0

    while (rawRanges.length < MAX_RANGES * 2) {
      const idx = folded.indexOf(token, from)

      if (idx === -1) break
      const start = startMap[idx]
      const end = endMap[idx + token.length - 1]

      if (start !== undefined && end !== undefined) rawRanges.push({ start, end })
      from = idx + token.length
    }
  }

  return mergeRanges(rawRanges).slice(0, MAX_RANGES)
}

/** Bounded anchors from both ends so repetition cannot hide a later mention. */
export function findContextMatchRanges(text: string, tokens: readonly string[]): HighlightRange[] {
  if (!text || !tokens.length) return []
  const { folded, startMap, endMap } = foldTextWithMap(text)
  const ranges: HighlightRange[] = []

  for (const token of new Set(tokens.map(foldToken).filter(Boolean))) {
    const record = (index: number) => {
      const start = startMap[index]
      const end = endMap[index + token.length - 1]

      if (start !== undefined && end !== undefined) ranges.push({ start, end })
    }
    let first = 0
    let last = folded.length - token.length

    for (let count = 0; count < 4 && first <= last; count++) {
      const near = folded.indexOf(token, first)
      const far = folded.lastIndexOf(token, last)

      if (near === -1 || far < near) break
      record(near)
      if (far !== near) record(far)
      first = near + token.length
      last = far - token.length
    }
  }
  const merged = mergeRanges(ranges)

  return merged.length > 8 ? [...merged.slice(0, 4), ...merged.slice(-4)] : merged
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
