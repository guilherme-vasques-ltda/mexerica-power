// A line comparison of two texts for the version history (MEP-1307): `+ ` added, `- ` removed,
// `  ` kept. Past the cell budget it falls back to everything removed then everything added.
import { alignLists } from '../../../../backend/src/mexerica/file-approval/align.ts'

const MAX_CELLS = 4_000_000

export function lineDiff(before: string, after: string): string[] {
  const a = before.split('\n')
  const b = after.split('\n')

  return alignLists(a, b, (cells) => cells <= MAX_CELLS).map((step) => {
    if (!('after' in step)) return `- ${a[step.before] ?? ''}`

    return `${'before' in step ? ' ' : '+'} ${b[step.after] ?? ''}`
  })
}

/** A line of Markdown as a person reads it: no heading marks, bullets as dots, no bold stars. */
export function readableLine(text: string) {
  const heading = /^#{1,6}\s+/u.exec(text)
  const plain = (heading ? text.slice(heading[0].length) : text)
    .replace(/^(\s*)[-*+]\s+/u, '$1• ')
    .replaceAll(/\*\*(.+?)\*\*/gu, '$1')
    .replaceAll(/`([^`]+)`/gu, '$1')

  return { plain, heading: Boolean(heading) }
}
