// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { InkFrameSize, InkOp } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { OcrLabel } from './label-match.ts'

type Rect = OcrLabel['rect']
type Edges = { left: number; top: number; right: number; bottom: number }

const PADDING = 6
const STROKE_MARGIN = 2
const ARROW_GAP = 6
const ARROW_REACH = 90
const ARROW_MIN = 16

function intersects(a: Edges, b: Edges) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

function inset(rect: Edges, by: number): Edges {
  return {
    left: rect.left + by,
    top: rect.top + by,
    right: rect.right - by,
    bottom: rect.bottom - by,
  }
}

function contains(outer: Edges, inner: Edges) {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom
  )
}

function enclosingEllipse(rect: Edges): Edges {
  const dx = ((rect.right - rect.left) * (Math.SQRT2 - 1)) / 2
  const dy = ((rect.bottom - rect.top) * (Math.SQRT2 - 1)) / 2

  return {
    left: Math.floor(rect.left - dx),
    top: Math.floor(rect.top - dy),
    right: Math.ceil(rect.right + dx),
    bottom: Math.ceil(rect.bottom + dy),
  }
}

function fitsArrowPill(note: string, x: number, y: number, frame: Edges, outline: Edges) {
  const width = Math.min(260, Math.max(56, Array.from(note).length * 7.5 + 22))
  const pill = { left: x, top: y - 24, right: x + width, bottom: y }

  return contains(inset(frame, 4), pill) && !intersects(inset(pill, -STROKE_MARGIN), outline)
}

function pointArrow(
  outline: Edges,
  frame: Edges,
  others: readonly Edges[],
  note?: string,
  curved = false,
): InkOp | undefined {
  const { left, top, right, bottom } = outline
  const x = (left + right) / 2
  const y = (top + bottom) / 2
  const candidates = [
    { x2: left - ARROW_GAP, y2: y, dx: -1, dy: 0, room: left - 2 * ARROW_GAP },
    { x2: right + ARROW_GAP, y2: y, dx: 1, dy: 0, room: frame.right - right - 2 * ARROW_GAP },
    { x2: x, y2: top - ARROW_GAP, dx: 0, dy: -1, room: top - 2 * ARROW_GAP },
    { x2: x, y2: bottom + ARROW_GAP, dx: 0, dy: 1, room: frame.bottom - bottom - 2 * ARROW_GAP },
  ]

  for (const { x2, y2, dx, dy, room } of candidates) {
    if (room < ARROW_MIN) continue
    const length = Math.min(room, ARROW_REACH)
    const x1 = x2 + dx * length
    const y1 = y2 + dy * length
    const path = inset(
      {
        left: Math.min(x1, x2),
        top: Math.min(y1, y2),
        right: Math.max(x1, x2),
        bottom: Math.max(y1, y2),
      },
      curved ? -24 : -ARROW_GAP,
    )

    if (!contains(frame, path) || others.some((other) => intersects(path, other))) continue

    return {
      op: 'arrow',
      x1,
      y1,
      x2,
      y2,
      straight: !curved,
      ...(note && fitsArrowPill(note, x1, y1, frame, outline) ? { label: note } : {}),
    }
  }
}

function noteBesideArrow(
  text: string,
  arrow: Extract<InkOp, { op: 'arrow' }>,
  frame: Edges,
  occupied: readonly Edges[],
): InkOp | undefined {
  const { x1, y1, x2, y2 } = arrow

  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return
  const width = Math.max(60, Array.from(text).length * 10)
  const height = 28
  const clear = 16
  const x = Math.min(Math.max(12, x1 - width / 2), frame.right - width - 12)
  const side = x1 <= x2 ? x1 - width - clear : x1 + clear
  const candidates = [
    { x, y: y1 <= y2 ? y1 - height - clear : y1 + clear },
    { x: side, y: y1 - height / 2 },
    { x: x1 < frame.right / 2 ? x1 + clear : x1 - width - clear, y: y1 - height - clear },
  ]
  const path = inset(
    {
      left: Math.min(x1, x2),
      top: Math.min(y1, y2),
      right: Math.max(x1, x2),
      bottom: Math.max(y1, y2),
    },
    -10,
  )
  const slot = candidates.find(({ x, y }) => {
    const box = { left: x, top: y, right: x + width, bottom: y + height }

    return (
      y >= 35 &&
      contains(inset(frame, 10), box) &&
      !intersects(box, path) &&
      occupied.every((other) => !intersects(box, other))
    )
  })

  return slot && { op: 'text', ...slot, text }
}

export function pointTextOps(
  found: readonly OcrLabel[],
  window: Rect,
  { width, height }: InkFrameSize,
  circle: boolean,
  {
    annotate = false,
    controls = [],
    hud,
    writtenNote,
  }: {
    annotate?: boolean
    controls?: readonly OcrLabel[]
    hud?: Rect | null
    writtenNote?: string
  } = {},
): InkOp[] {
  const frame = { left: 0, top: 0, right: width, bottom: height }
  const bounds = ({ x, y, width, height }: Rect) => ({
    left: x - window.x,
    top: y - window.y,
    right: x - window.x + width,
    bottom: y - window.y + height,
  })
  const obstacles = controls
    .map(({ rect }) => bounds(rect))
    .filter((rect) => intersects(frame, rect))
  const hudBounds = hud && inset(bounds(hud), -20)
  const marks = found.flatMap(({ rect }) => {
    const word = bounds(rect)

    if (!intersects(frame, word)) return []
    const padded = inset(word, -PADDING)
    const box = {
      left: Math.max(0, Math.floor(padded.left)),
      top: Math.max(0, Math.floor(padded.top)),
      right: Math.min(width, Math.ceil(padded.right)),
      bottom: Math.min(height, Math.ceil(padded.bottom)),
    }

    return [{ box, ellipse: circle ? enclosingEllipse(padded) : null }]
  })
  const outlines = marks.map(({ box, ellipse }) => {
    const useEllipse =
      ellipse &&
      contains(inset(frame, STROKE_MARGIN), ellipse) &&
      !marks.some((other) => other.box !== box && intersects(ellipse, other.box))

    return {
      op: useEllipse ? ('ellipse' as const) : ('box' as const),
      rect: useEllipse ? ellipse : box,
    }
  })

  const note =
    !annotate && found.length === 1 ? Array.from(found[0].text).slice(0, 40).join('') : undefined

  if (writtenNote && (outlines.length !== 1 || Array.from(writtenNote).length > 34)) return []

  return outlines.flatMap(({ op, rect }, i) => {
    if (hudBounds && intersects(rect, hudBounds)) return []
    const { left, top, right, bottom } = rect
    const others = outlines.filter((_, j) => j !== i).map((outline) => outline.rect)
    const nearby = obstacles.filter((obstacle) => !contains(rect, obstacle))

    if (hudBounds) nearby.push(hudBounds)
    const arrow = pointArrow(rect, frame, [...others, ...nearby], note, annotate)
    const outline = { op, x: left, y: top, w: right - left, h: bottom - top }

    if (writtenNote) {
      const note =
        arrow?.op === 'arrow' && noteBesideArrow(writtenNote, arrow, frame, [rect, ...nearby])

      return note && arrow ? [outline, arrow, note] : []
    }

    return arrow ? [outline, arrow] : [outline]
  })
}
