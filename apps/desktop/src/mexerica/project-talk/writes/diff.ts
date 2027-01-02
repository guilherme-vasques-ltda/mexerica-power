// The difference of one file, line by line, as the person reads it before saying yes (MEP-2716).
import { UNSEEN } from '../../../../../runtime/image/mexerica/project-files/names.mjs'

export type DiffRow = { kind: 'same' | 'add' | 'del' | 'gap'; text: string }

/** Past this a change is shown cut, and starts unticked. */
export const SHOWN_ROWS = 200
/** A line this long hides its end: it counts as a large change too. */
const LONG_LINE = 500
const CONTEXT = 3
const LCS_CELLS = 4_000_000
/** What cannot be seen is drawn as its code. */
const HIDDEN = new RegExp(UNSEEN.source, 'gu')

const visible = (line: string) =>
  line.replace(
    HIDDEN,
    (one) => `⟨U+${one.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`,
  )

const linesOf = (text: string | null) => {
  if (!text) return []
  const lines = text.replaceAll('\r\n', '\n').split('\n')

  if (lines.at(-1) === '') lines.pop()

  return lines
}

/** The middle part: the longest common lines stay, the rest leaves or enters. */
function middle(before: string[], after: string[]): DiffRow[] {
  const removed = () => before.map((text): DiffRow => ({ kind: 'del', text }))
  const added = () => after.map((text): DiffRow => ({ kind: 'add', text }))

  if (before.length * after.length > LCS_CELLS) return [...removed(), ...added()]
  const width = after.length + 1
  const kept = new Uint32Array((before.length + 1) * width)

  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      kept[i * width + j] =
        before[i] === after[j]
          ? kept[(i + 1) * width + j + 1] + 1
          : Math.max(kept[(i + 1) * width + j], kept[i * width + j + 1])
  const rows: DiffRow[] = []
  let i = 0
  let j = 0

  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      rows.push({ kind: 'same', text: before[i] })
      i++
      j++
    } else if (
      j >= after.length ||
      (i < before.length && kept[(i + 1) * width + j] >= kept[i * width + j + 1])
    )
      rows.push({ kind: 'del', text: before[i++] })
    else rows.push({ kind: 'add', text: after[j++] })
  }

  return rows
}

export function diffRows(before: string | null, after: string | null) {
  const a = linesOf(before)
  const b = linesOf(after)
  let head = 0
  let tail = 0

  while (head < a.length && head < b.length && a[head] === b[head]) head++
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail))
    tail++
  const all: DiffRow[] = [
    ...a.slice(0, head).map((text): DiffRow => ({ kind: 'same', text })),
    ...middle(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
    ...a.slice(a.length - tail).map((text): DiffRow => ({ kind: 'same', text })),
  ]
  const near = new Set<number>()

  all.forEach((row, index) => {
    if (row.kind !== 'same')
      for (let at = index - CONTEXT; at <= index + CONTEXT; at++) near.add(at)
  })
  const rows: DiffRow[] = []

  all.forEach((row, index) => {
    if (near.has(index)) rows.push({ kind: row.kind, text: visible(row.text) })
    else if (rows.at(-1)?.kind !== 'gap') rows.push({ kind: 'gap', text: '…' })
  })

  return {
    rows,
    removed: all.filter((row) => row.kind === 'del').length,
    added: all.filter((row) => row.kind === 'add').length,
    large:
      rows.length > SHOWN_ROWS ||
      all.some((row) => row.kind === 'add' && row.text.length > LONG_LINE),
  }
}
