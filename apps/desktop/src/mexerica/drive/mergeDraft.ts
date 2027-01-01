// Joins two edits of the same starting text when they touched different parts. When in doubt it
// reports a conflict: nothing anyone wrote may be lost or repeated.
import { sameDraft, validDraft } from './EditorDraft.ts'
import { clashing, compare, isReplacement, sameHunk, unitsOf } from './mergeHunks.ts'

import type { Draft } from './EditorDraft.ts'
import type { Piece } from './markdownBlocks.ts'
import type { Hunk, Side } from './mergeHunks.ts'

export type Clash = {
  field: 'title' | 'folder' | 'template' | 'content'
  base: string
  mine: string
  theirs: string
}
export type Merge = { merged: Draft; conflicts?: never } | { conflicts: Clash[]; merged?: never }

type Text = Omit<Clash, 'field'>
const MAX_CELLS = 4_000_000

function pick<T>(base: T, mine: T, theirs: T): T | undefined {
  if (mine === base) return theirs

  return theirs === base || mine === theirs ? mine : undefined
}

/** What one side has where base had units `start` to `end`. */
function sideText(base: Piece[], side: Side, start: number, end: number) {
  const units: Piece[] = []

  let index = start

  while (index <= end) {
    const hunk = side.hunks.find((item) => item.start === index && item.end <= end)

    units.push(...(hunk?.add ?? []))
    if (hunk && hunk.end > index) index = hunk.end
    else {
      if (index < end) units.push(side.kept[index] ?? base[index])
      index += 1
    }
  }

  return units.map((unit, index) => (index ? unit.before : '') + unit.text).join('')
}

/** The stretches where the two sides cannot be joined, each as base, mine and theirs. */
function regions(base: Piece[], mine: Side, theirs: Side, bad: Set<Hunk>) {
  const found: { start: number; end: number; bad: boolean }[] = []
  const hunks = [...mine.hunks, ...theirs.hunks].sort((a, b) => a.start - b.start || a.end - b.end)

  for (const hunk of hunks) {
    const last = found.at(-1)

    if (last && hunk.start <= last.end) {
      last.end = Math.max(last.end, hunk.end)
      last.bad ||= bad.has(hunk)
    } else found.push({ start: hunk.start, end: hunk.end, bad: bad.has(hunk) })
  }

  return found
    .filter((region) => region.bad)
    .map(({ start, end }) => ({
      base: sideText(base, { tail: '', hunks: [], kept: [], added: new Map() }, start, end),
      mine: sideText(base, mine, start, end),
      theirs: sideText(base, theirs, start, end),
    }))
}

/** The joined units in order. Only called when no hunks collide. */
function assemble(base: Piece[], mine: Side, theirs: Side) {
  const out: Piece[] = []
  const hunks = [
    ...mine.hunks.map((hunk) => ({ ...hunk, own: mine, other: theirs })),
    ...theirs.hunks
      .filter((hunk) => !mine.hunks.some((item) => sameHunk(item, hunk)))
      .map((hunk) => ({ ...hunk, own: theirs, other: mine })),
  ].sort((a, b) => a.start - b.start || a.end - b.end)
  let at = 0
  const separator = (index: number, a?: Piece, b?: Piece) => {
    const before = base[index].before

    return pick(before, a?.before ?? before, b?.before ?? before) ?? b?.before ?? before
  }
  const keep = (until: number) => {
    for (; at < until; at++)
      out.push({
        text: base[at].text,
        before: separator(at, mine.kept[at], theirs.kept[at]),
      })
  }

  for (const hunk of hunks) {
    keep(hunk.start)
    if (isReplacement(hunk))
      out.push({
        text: hunk.add[0].text,
        before: separator(hunk.start, hunk.add[0], hunk.other.kept[hunk.start]),
      })
    else out.push(...hunk.add)
    at = Math.max(at, hunk.end)
  }
  keep(base.length)

  return out
}

// The text field turns every line break into LF, whatever the document had.
const lf = (text: string) => text.replaceAll(/\r\n?/g, '\n')

type Content = { text: string; clashes?: never } | { clashes: Text[]; text?: never }

function mergeContent(base: string, mine: string, theirs: string): Content {
  const picked = pick(base, mine, theirs)

  if (picked !== undefined) return { text: picked }
  const whole = { clashes: [{ base, mine, theirs }] }
  const start = unitsOf(lf(base))
  const over: number[] = []
  const spend = (cells: number) => {
    if (cells > MAX_CELLS) over.push(cells)

    return cells <= MAX_CELLS
  }
  const a = compare(start.units, lf(mine), spend)
  const b = compare(start.units, lf(theirs), spend)

  if (over.length) return whole
  const bad = clashing(start.units, a, b)

  if (bad.size) return { clashes: regions(start.units, a, b, bad) }
  const units = assemble(start.units, a, b)
  const text =
    units
      .map((unit, index) =>
        index && !unit.before.includes('\n') ? `\n\n${unit.text}` : unit.before + unit.text,
      )
      .join('') + (pick(start.tail, a.tail, b.tail) ?? b.tail)
  const read = unitsOf(text).units

  // Joined text that reads differently (a fence left open, a line absorbed by a table) is not safe.
  return read.length === units.length && read.every((unit, i) => unit.text === units[i]?.text)
    ? { text }
    : whole
}

export function mergeDraft(base: Draft, mine: Draft, theirs: Draft): Merge {
  const conflicts: Clash[] = []
  const field = <T extends string | boolean>(name: Clash['field'], a: T, b: T, c: T) => {
    const value = pick(a, b, c)

    if (value === undefined)
      conflicts.push({ field: name, base: String(a), mine: String(b), theirs: String(c) })

    return value ?? c
  }
  const title = field('title', base.title, mine.title, theirs.title)
  const folder = field('folder', base.folder, mine.folder.normalize('NFC'), theirs.folder)
  const template = field('template', base.template, mine.template, theirs.template)
  const content = mergeContent(base.content, mine.content, theirs.content)

  conflicts.push(...(content.clashes ?? []).map((text): Clash => ({ field: 'content', ...text })))
  if (conflicts.length || content.text === undefined) return { conflicts }

  return { merged: { title, folder, content: content.text, template } }
}

/** What can be offered for a document that changed elsewhere; `null` when joining does not apply. */
export function offerJoin(
  base: Draft | undefined,
  draft: Draft,
  head: Draft & { scope: string },
  editable: boolean,
): Merge | null {
  if (!base || !editable || head.scope !== 'personal' || sameDraft(base, head)) return null
  const result = mergeDraft(base, draft, head)
  const { merged } = result
  // Already all in the current version: there is nothing to join.
  const same =
    merged &&
    sameDraft(
      { ...merged, content: lf(merged.content) },
      {
        ...head,
        content: lf(head.content),
      },
    )

  return merged && (same || !validDraft(merged)) ? null : result
}
