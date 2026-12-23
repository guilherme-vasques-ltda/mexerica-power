// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Free drawing in Live: the model names points on the picture it saw, from 0 to 1000 each way, and
// main turns them into ink on the window in front. Ink checks the window, the text and the limits.
import type { InkOp } from '../../../../../../packages/skyberga/src/v1.5.ts'

export const DRAW_SHAPES = ['box', 'circle', 'line', 'arrow', 'pen', 'text'] as const
export type DrawShape = {
  shape: (typeof DRAW_SHAPES)[number]
  points: { x: number; y: number }[]
  text?: string
}

const SPAN = 1000
const MAX_SHAPES = 8
const MAX_PEN_POINTS = 48
const MAX_TEXT = 80
// Control, separator and bidirectional override characters a drawing may not carry.
const unsafe = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u

function readShape(value: unknown): DrawShape | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { shape, points, text, ...rest } = value as Record<string, unknown>
  const kind = DRAW_SHAPES.find((name) => name === shape)

  if (
    !kind ||
    Object.keys(rest).length ||
    !Array.isArray(points) ||
    points.length % 2 ||
    points.length > MAX_PEN_POINTS * 2 ||
    !points.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= SPAN)
  )
    return null
  const count = points.length / 2

  if (kind === 'pen' ? count < 2 : count !== (kind === 'text' ? 1 : 2)) return null
  if (text === undefined ? kind === 'text' : kind !== 'text' && kind !== 'arrow') return null
  if (
    text !== undefined &&
    (typeof text !== 'string' ||
      !text.trim() ||
      unsafe.test(text) ||
      Array.from(text).length > MAX_TEXT)
  )
    return null
  const flat = points as number[]

  return {
    shape: kind,
    points: Array.from({ length: count }, (_, i) => ({ x: flat[i * 2]!, y: flat[i * 2 + 1]! })),
    ...(typeof text === 'string' ? { text: text.trim() } : {}),
  }
}

/** The shapes a `draw` call asks for, or null when any of them is malformed. */
export function readShapes(value: unknown): DrawShape[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_SHAPES) return null
  const shapes = value.map(readShape)

  return shapes.every((shape) => shape !== null) ? shapes : null
}

/** The same shapes in the ink frame of the window in front. */
export function drawOps(
  shapes: readonly DrawShape[],
  frame: { width: number; height: number },
): InkOp[] {
  return shapes.map(({ shape, points, text }): InkOp => {
    const at = points.map(({ x, y }) => ({
      x: Math.round((x / SPAN) * frame.width),
      y: Math.round((y / SPAN) * frame.height),
    }))
    const [a, b = a] = at as [(typeof at)[0], (typeof at)[0]?]
    const area = {
      x: Math.min(a.x, b.x, frame.width - 1),
      y: Math.min(a.y, b.y, frame.height - 1),
      w: Math.max(1, Math.abs(a.x - b.x)),
      h: Math.max(1, Math.abs(a.y - b.y)),
    }

    switch (shape) {
      case 'box':
        return { op: 'box', ...area }
      case 'circle':
        return { op: 'ellipse', ...area }
      case 'line':
        return { op: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }
      case 'arrow':
        return { op: 'arrow', x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...(text ? { label: text } : {}) }
      case 'pen':
        return { op: 'stroke', points: at }
      case 'text':
        return { op: 'text', ...a, text: text ?? '' }
      default:
        return shape satisfies never
    }
  })
}
