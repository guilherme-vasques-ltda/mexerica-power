// What the tool puts right by itself before the picture is taken: an accent that touches the line
// above, and a small dash that stands for nothing. Plain measures, nothing runs inside the page.
import type { Box, Line, Shape } from './layout.ts'

/** How far the letters reach from the baseline, in parts of the font's size. */
type Reach = { accent: number; lowAccent: number; below: number; cedilla: number }
const REACH: Record<string, Reach> = {
  anton: { accent: 1.1, lowAccent: 1.11, below: 0.13, cedilla: 0.31 },
  'archivo black': { accent: 0.885, lowAccent: 0.8, below: 0.21, cedilla: 0.21 },
  fraunces: { accent: 0.942, lowAccent: 0.76, below: 0.245, cedilla: 0.23 },
  nunito: { accent: 0.96, lowAccent: 0.82, below: 0.21, cedilla: 0.2 },
}
const OTHER: Reach = { accent: 1, lowAccent: 0.85, below: 0.25, cedilla: 0.25 }
/** Å and Ů stand this much taller than the other accented capitals. */
const RING = 0.13
/** The clear space kept between an accent and the line above it. */
const CLEAR = 0.08

const reachOf = ({ family }: Line) => REACH[family.replace(' variable', '')] ?? OTHER

/** How far the line rises above its baseline where it has accents; 0 where it has none. */
function accentOf(line: Line) {
  const { accent, lowAccent } = reachOf(line)
  const marked = (line.text.match(/\p{L}\p{M}*/gu) ?? []).filter((letter) =>
    /[\u0300-\u0326\u0328-\u036F]/u.test(letter.normalize('NFD')),
  )

  if (!marked.length) return 0
  const capital = marked.some((letter) => letter !== letter.toLowerCase())
  const ring = marked.some((letter) => /[ÅŮ]/u.test(letter)) ? RING : 0

  return (capital ? accent + ring : lowAccent) * line.size
}

function belowOf(line: Line) {
  const { below, cedilla } = reachOf(line)
  const reach = /[çşţ]/iu.test(line.text) ? cedilla : /[gjpqyQ,;]/u.test(line.text) ? below : 0

  return reach * line.size
}

const overlap = (a: number, aSize: number, b: number, bSize: number) =>
  Math.min(a + aSize, b + bSize) - Math.max(a, b)

/** What to add so an accent clears the line above it, and stays inside the box painted behind it. */
export type Room = {
  block: number
  kind: 'line-height' | 'padding-top'
  value: number
  text: string
}

export function roomForAccents(lines: Line[]): Room[] {
  const rooms = new Map<string, Room>()
  const ask = (room: Room) => {
    const key = `${String(room.block)} ${room.kind}`

    if (room.value > (rooms.get(key)?.value ?? 0)) rooms.set(key, room)
  }

  for (const line of lines) {
    const { baseline, size, text, block, backdrop } = line
    const accent = accentOf(line)

    if (!accent || block < 0) continue
    if (backdrop) {
      const value = Math.ceil(backdrop.y + CLEAR * size + accent - baseline)

      if (value > 0) ask({ block: backdrop.node, kind: 'padding-top', value, text })
    }
    for (const above of lines) {
      const distance = baseline - above.baseline

      if (
        distance < size / 3 ||
        distance > size * 2 ||
        overlap(line.x, line.width, above.x, above.width) <= 0
      )
        continue
      const missing = Math.ceil(accent + belowOf(above) + CLEAR * size - distance)

      if (missing <= 0) continue
      ask(
        above.block === block
          ? { block, kind: 'line-height', value: Math.ceil(distance + missing), text }
          : { block, kind: 'padding-top', value: missing, text },
      )
    }
  }

  return [...rooms.values()]
}

const DASH_HEIGHT = 16
const DASH_WIDTH = 0.3
/** So many alike in one row count something, as the steps of a series do. */
const SERIES = 3

const touches = (a: Box, b: Box) =>
  overlap(a.x, a.width, b.x, b.width) >= 0 && overlap(a.y, a.height, b.y, b.height) >= 0

/**
 * Short thin dashes with no text, that are not the filled part of a bar nor one of a series.
 * `data-funcao` on the element keeps one that does mean something.
 */
export function looseDashes(shapes: Shape[], screenWidth: number): Shape[] {
  const dashes = shapes.filter(
    ({ width, height }) =>
      height > 0 &&
      height <= DASH_HEIGHT &&
      width >= height * 3 &&
      width <= screenWidth * DASH_WIDTH,
  )

  return dashes.filter(
    (dash) =>
      !dash.kept &&
      !shapes.some(
        (other) => other !== dash && other.height <= dash.height * 4 && touches(dash, other),
      ) &&
      dashes.filter((other) => Math.abs(other.y - dash.y) <= 2).length < SERIES,
  )
}

const isNumber = (text: string) => /^[\d\s.,%+\-–−R$€£kx]+$/iu.test(text) && /\d/u.test(text)

/** Numbers and labels set side by side where a label sits nearer the next number than its own. */
export function looseNumbers(lines: Line[]): string[] {
  return lines.flatMap((first) => {
    if (!isNumber(first.text)) return []
    const row = lines
      .filter(
        (line) =>
          overlap(line.y, line.height, first.y, first.height) >=
          Math.min(line.height, first.height) / 2,
      )
      .sort((a, b) => a.x - b.x)

    if (row[0] !== first) return []
    const [, label, next] = row

    if (!label || isNumber(label.text)) return []
    const own = label.x - (first.x + first.width)
    const crowded = next && isNumber(next.text) && next.x - (label.x + label.width) < own
    const centers = first.y + first.height / 2 - (label.y + label.height / 2)
    const crooked =
      Math.abs(first.baseline - label.baseline) > first.size * 0.15 &&
      Math.abs(centers) > first.size * 0.15

    return crowded || crooked ? [row.map(({ text }) => text.trim()).join(' ')] : []
  })
}
