// What each side changed, block by block, and which of those changes cannot be joined.
import { alignLists } from '../../../../../packages/file-changes/src/align.ts'

import { listItems, splitBlocks } from './markdownBlocks.ts'

import type { Piece } from './markdownBlocks.ts'

/** Base units `start` to `end` replaced by `add` on one side. */
export type Hunk = { start: number; end: number; add: Piece[] }
export type Side = {
  tail: string
  hunks: Hunk[]
  kept: (Piece | undefined)[]
  /** Each text this side added, with the hunks that add it. */
  added: Map<string, Set<Hunk>>
}

/** Blocks as they are, except lists, where each item stands alone. */
export function unitsOf(source: string) {
  const { blocks, tail } = splitBlocks(source)
  const units = blocks.flatMap((block): Piece[] =>
    block.kind === 'list'
      ? listItems(block.text).map((item, index) =>
          index ? item : { before: block.before, text: item.text },
        )
      : [block],
  )

  return { units, tail }
}

export function compare(base: Piece[], source: string, spend: (cells: number) => boolean): Side {
  const { units, tail } = unitsOf(source)
  const side: Side = { tail, hunks: [], kept: [], added: new Map() }
  const texts = (list: Piece[]) => list.map((unit) => unit.text)
  let hunk: Hunk | undefined
  let at = 0

  for (const step of alignLists(texts(base), texts(units), spend))
    if ('before' in step && 'after' in step) {
      side.kept[step.before] = units[step.after]
      hunk = undefined
      at = step.before + 1
    } else {
      if (!hunk) {
        hunk = { start: at, end: at, add: [] }
        side.hunks.push(hunk)
      }
      if ('before' in step) {
        at = step.before + 1
        hunk.end = at
      } else {
        const unit = units[step.after]!

        hunk.add.push(unit)
        side.added.set(unit.text, (side.added.get(unit.text) ?? new Set()).add(hunk))
      }
    }

  return side
}

export const isReplacement = (hunk: Hunk) => hunk.end - hunk.start === 1 && hunk.add.length === 1
const isInsertion = (hunk: Hunk) => hunk.start === hunk.end

export const sameHunk = (a: Hunk, b: Hunk) =>
  a.start === b.start &&
  a.end === b.end &&
  a.add.length === b.add.length &&
  a.add.every((unit, index) => unit.text === b.add[index]?.text)
const touch = (a: Hunk, b: Hunk) => a.start <= b.end && b.start <= a.end

function collide(a: Hunk, b: Hunk) {
  if (!touch(a, b)) return false
  if (a.start < b.end && b.start < a.end) return true

  return !(
    (isReplacement(a) && (isReplacement(b) || isInsertion(b))) ||
    (isReplacement(b) && isInsertion(a))
  )
}

/** Whether this side writes again, somewhere, a block that the hunk takes out. */
const movesAway = (base: Piece[], side: Side, hunk: Hunk) =>
  base.slice(hunk.start, hunk.end).some(({ text }) => side.added.has(text))

export function clashing(base: Piece[], mine: Side, theirs: Side) {
  const bad = new Set<Hunk>()
  const shared = new Set<Hunk>()

  for (const a of mine.hunks)
    for (const b of theirs.hunks)
      if (sameHunk(a, b)) shared.add(a).add(b)
      // Next to a block that moved, what was written there may belong to either place.
      else if (
        collide(a, b) ||
        (touch(a, b) && (movesAway(base, mine, a) || movesAway(base, theirs, b)))
      )
        bad.add(a).add(b)
  // The same text added in two places would be repeated in the joined document.
  for (const [text, hunks] of mine.added)
    for (const a of hunks)
      for (const b of theirs.added.get(text) ?? []) if (!sameHunk(a, b)) bad.add(a).add(b)
  // Both took a block out: text one side alone wrote elsewhere may be its edited copy.
  const alone = [...mine.hunks, ...theirs.hunks].filter(
    (hunk) => hunk.add.length && !isReplacement(hunk) && !shared.has(hunk),
  )

  for (const hunk of shared) {
    if (!hunk.add.length && alone.length) for (const other of [hunk, ...alone]) bad.add(other)
    // Removed by both but written again by only one: moved here, deleted there.
    for (const { text } of base.slice(hunk.start, hunk.end)) {
      const here = mine.added.get(text)
      const there = theirs.added.get(text)

      if (Boolean(here) !== Boolean(there))
        for (const other of [hunk, ...(here ?? there)!]) bad.add(other)
    }
  }

  return bad
}
