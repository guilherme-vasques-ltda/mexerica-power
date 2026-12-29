import { alignLists } from '../../../../backend/src/mexerica/file-approval/align.ts'

import { lineDiff, readableLine } from './lineDiff.ts'

// Lines this alike, or more, are shown as one changed line with its words marked.
const ALIKE = 0.4
// Cells all the word comparisons of one text may use together; past it, all between a line's
// equal ends is marked.
const WORD_CELLS = 6_000_000
// Past this many combinations, the lines of a block are matched by position.
const BLOCK_CELLS = 40_000

export type Part = { text: string; changed: boolean }
/** One line of the comparison. `changed` pairs the old line with the new one: with the words marked
 *  in `parts`, or whole when `parts` is null. `formatting` is a pair that reads the same. */
export type Row =
  | { kind: 'same'; before: string; after: string }
  | { kind: 'removed'; before: string }
  | { kind: 'added'; after: string }
  | { kind: 'formatting'; before: string; after: string }
  | {
      kind: 'changed'
      before: string
      after: string
      parts: { before: Part[]; after: Part[] } | null
    }

type Token = { text: string; key: string; space: boolean; word: boolean }
type Line = { raw: string; tokens: Token[]; bag: Map<string, number>; size: number }

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

function readLine(raw: string): Line {
  const tokens = Array.from(
    segmenter.segment(readableLine(raw).plain),
    ({ segment, isWordLike }) => ({
      text: segment,
      key: segment.normalize('NFC'),
      space: !segment.trim(),
      word: Boolean(isWordLike),
    }),
  )
  const words = tokens.filter((token) => token.word)
  const counted = words.length ? words : tokens.filter((token) => !token.space)
  const bag = new Map<string, number>()

  for (const { key } of counted) {
    const word = key.toLowerCase()

    bag.set(word, (bag.get(word) ?? 0) + 1)
  }

  return { raw, tokens, bag, size: counted.length }
}

/** How much two lines have in common, from 0 to 1. */
function likeness(a: Line, b: Line) {
  if (a.raw === b.raw || (!a.size && !b.size)) return 1
  let shared = 0

  for (const [word, count] of a.bag) shared += Math.min(count, b.bag.get(word) ?? 0)

  return (2 * shared) / (a.size + b.size)
}

function markParts(tokens: Token[], kept: Set<Token>): Part[] {
  const parts: Part[] = []

  tokens.forEach((token, index) => {
    const inside = index > 0 && index < tokens.length - 1
    const changed = token.space
      ? inside && !kept.has(tokens[index - 1]) && !kept.has(tokens[index + 1])
      : !kept.has(token)
    const last = parts.at(-1)

    if (last?.changed === changed) last.text += token.text
    else parts.push({ text: token.text, changed })
  })

  return parts
}

function compareLines(a: Line, b: Line, spend: (cells: number) => boolean): Row {
  const pair = { before: a.raw, after: b.raw }

  if (a.raw === b.raw) return { kind: 'same', ...pair }
  const from = a.tokens.filter((token) => !token.space)
  const to = b.tokens.filter((token) => !token.space)
  const steps = alignLists(
    from.map((token) => token.key),
    to.map((token) => token.key),
    spend,
  )
  const kept = new Set<Token>()

  for (const step of steps)
    if ('before' in step && 'after' in step) {
      kept.add(from[step.before])
      kept.add(to[step.after])
    }
  if (kept.size === from.length + to.length) return { kind: 'formatting', ...pair }

  return {
    kind: 'changed',
    ...pair,
    parts: { before: markParts(a.tokens, kept), after: markParts(b.tokens, kept) },
  }
}

/** Which old line became which new one inside a block, in order: the pairing with the most in
 *  common, or by position when the block is too large. */
function matchLines(a: Line[], b: Line[]): [number, number][] {
  const alike = (i: number, j: number) => {
    const score = likeness(a[i], b[j])

    return score >= ALIKE ? score : 0
  }

  if (a.length * b.length > BLOCK_CELLS)
    return Array.from({ length: Math.min(a.length, b.length) }, (_, n): [number, number] => [
      n,
      n,
    ]).filter(([i, j]) => alike(i, j) > 0)
  const width = b.length + 1
  const scores = new Float64Array(a.length * b.length)
  const best = new Float64Array((a.length + 1) * width)

  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const score = alike(i, j)

      scores[i * b.length + j] = score
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j],
        best[i * width + j + 1],
        score ? best[(i + 1) * width + j + 1] + score : 0,
      )
    }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0

  while (i < a.length && j < b.length) {
    const score = scores[i * b.length + j]
    const here = best[i * width + j]

    if (score && here === best[(i + 1) * width + j + 1] + score) {
      pairs.push([i, j])
      i += 1
      j += 1
    } else if (here === best[(i + 1) * width + j]) i += 1
    else j += 1
  }

  return pairs
}

function compareBlock(
  removed: string[],
  added: string[],
  spend: (cells: number) => boolean,
): Row[] {
  const a = removed.map(readLine)
  const b = added.map(readLine)
  const rows: Row[] = []
  let i = 0
  let j = 0
  const upTo = (endA: number, endB: number) => {
    while (i < endA) rows.push({ kind: 'removed', before: a[i++].raw })
    while (j < endB) rows.push({ kind: 'added', after: b[j++].raw })
  }

  for (const [x, y] of matchLines(a, b)) {
    upTo(x, y)
    rows.push(compareLines(a[i++], b[j++], spend))
  }
  upTo(a.length, b.length)

  return rows
}

function budget() {
  let left = WORD_CELLS

  return (cells: number) => {
    if (cells > left) return false
    left -= cells

    return true
  }
}

/** Two texts line by line, and word by word where a line only changed in part. */
export function compareTexts(before: string, after: string): Row[] {
  const rows: Row[] = []
  const spend = budget()
  let removed: string[] = []
  let added: string[] = []
  // Blank lines after a change wait here: they belong to the block only if it goes on.
  let blanks: string[] = []
  const flush = () => {
    if (removed.length || added.length) rows.push(...compareBlock(removed, added, spend))
    for (const text of blanks) rows.push({ kind: 'same', before: text, after: text })
    removed = []
    added = []
    blanks = []
  }

  for (const line of lineDiff(before, after)) {
    const mark = line.slice(0, 1)
    const text = line.slice(2)

    if (mark === ' ') {
      if (!text.trim() && (removed.length || added.length)) blanks.push(text)
      else {
        flush()
        rows.push({ kind: 'same', before: text, after: text })
      }
      continue
    }
    removed.push(...blanks)
    added.push(...blanks)
    blanks = []
    if (mark === '-') removed.push(text)
    else added.push(text)
  }
  flush()

  return rows
}

/** A short text of its own, such as a title: always one changed line, never one gone and one new. */
export function compareLabel(before: string, after: string): Row {
  const a = readLine(before)
  const b = readLine(after)

  if (likeness(a, b) < ALIKE) return { kind: 'changed', before, after, parts: null }

  return compareLines(a, b, budget())
}

export function countRows(rows: Row[]) {
  const count = { changed: 0, added: 0, removed: 0 }

  for (const { kind } of rows) {
    if (kind === 'added' || kind === 'removed') count[kind] += 1
    else if (kind !== 'same') count.changed += 1
  }

  return count
}
