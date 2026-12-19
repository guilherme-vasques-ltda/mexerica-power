// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export const TOOL_SHORTCUTS = { d: 'draw', a: 'arrow', t: 'text', e: 'erase' } as const
export type AnnotationTool = (typeof TOOL_SHORTCUTS)[keyof typeof TOOL_SHORTCUTS]

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Size = { width: number; height: number }

export type DrawnStroke = {
  readonly id: number
  readonly kind: 'draw'
  readonly color: string
  readonly width: number
  readonly path: string
  readonly points: readonly Point[]
  readonly bounds: Rect
}

export type ArrowMark = {
  readonly id: number
  readonly kind: 'arrow'
  readonly color: string
  readonly width: number
  readonly path: string
  readonly from: Point
  readonly to: Point
  readonly bounds: Rect
}

export type TextMark = {
  readonly id: number
  readonly kind: 'text'
  readonly color: string
  readonly outline: string
  readonly size: number
  readonly text: string
  readonly x: number
  readonly y: number
  readonly bounds: Rect
}

export type Mark = DrawnStroke | ArrowMark | TextMark

export type AnnotationHistory = {
  readonly marks: readonly Mark[]
  readonly past: readonly (readonly Mark[])[]
}

export {
  clearMarks,
  distanceToSegment,
  EMPTY_HISTORY,
  findHitMarkIndex,
  hitTestMark,
  pushMarks,
  undoMarks,
} from './annotationHistory.ts'
export const STROKE_SCREEN_WIDTH = 4
export const LABEL_SCREEN_SIZE = 20
export const LABEL_FONT_FAMILY = 'system-ui, sans-serif'
export const LABEL_FONT_WEIGHT = 600

export function isImeKey(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229
}

export function displayToNatural(
  clientX: number,
  clientY: number,
  rect: Pick<Rect, 'x' | 'y' | 'width' | 'height'>,
  naturalSize: Size,
): { x: number; y: number; scaleX: number; scaleY: number; scale: number } {
  const safeW = rect.width > 0 ? rect.width : 1
  const safeH = rect.height > 0 ? rect.height : 1
  const scaleX = naturalSize.width / safeW
  const scaleY = naturalSize.height / safeH
  const rawX = (clientX - rect.x) * scaleX
  const rawY = (clientY - rect.y) * scaleY
  const x = Math.round(Math.max(0, Math.min(naturalSize.width, rawX)) * 10) / 10
  const y = Math.round(Math.max(0, Math.min(naturalSize.height, rawY)) * 10) / 10

  return { x, y, scaleX, scaleY, scale: (scaleX + scaleY) / 2 }
}

/** Builds a smoothed SVG path through the given natural-coordinate points. */
export function strokePath(points: readonly Point[]): string {
  if (points.length === 0) return ''
  const first = points[0]!

  if (points.length === 1) return `M ${first.x} ${first.y} L ${first.x} ${first.y}`
  if (points.length === 2) {
    const second = points[1]!

    return `M ${first.x} ${first.y} L ${second.x} ${second.y}`
  }

  let d = `M ${first.x} ${first.y}`

  for (let i = 1; i < points.length - 1; i++) {
    const cur = points[i]!
    const next = points[i + 1]!
    const midX = Math.round(((cur.x + next.x) / 2) * 10) / 10
    const midY = Math.round(((cur.y + next.y) / 2) * 10) / 10

    d += ` Q ${cur.x} ${cur.y} ${midX} ${midY}`
  }

  const last = points[points.length - 1]!

  return `${d} L ${last.x} ${last.y}`
}

export function pointsBounds(points: readonly Point[], padding: number): Rect {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }

  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 }

  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  }
}

export function strokeBounds(points: readonly Point[], width: number): Rect {
  return pointsBounds(points, width / 2 + 2)
}

export function arrowGeometry(
  from: Point,
  to: Point,
  width: number,
  naturalSize: Size,
): { path: string; bounds: Rect; tip: Point; left: Point; right: Point } | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const fraction = Math.min(
    1,
    dx === 0 ? 1 : ((dx > 0 ? naturalSize.width : 0) - from.x) / dx,
    dy === 0 ? 1 : ((dy > 0 ? naturalSize.height : 0) - from.y) / dy,
  )
  const length = Math.hypot(dx, dy) * fraction

  if (length < width) return null

  const tip = { x: from.x + dx * fraction, y: from.y + dy * fraction }
  const angle = Math.atan2(dy, dx)
  const head = Math.min(width * 4.5, length * 0.65)
  const left = {
    x: tip.x - head * Math.cos(angle - Math.PI / 7),
    y: tip.y - head * Math.sin(angle - Math.PI / 7),
  }
  const right = {
    x: tip.x - head * Math.cos(angle + Math.PI / 7),
    y: tip.y - head * Math.sin(angle + Math.PI / 7),
  }
  const path = `M ${from.x} ${from.y} L ${tip.x} ${tip.y} M ${left.x} ${left.y} L ${tip.x} ${tip.y} L ${right.x} ${right.y}`

  return {
    path,
    bounds: pointsBounds([from, tip, left, right], width / 2 + 2),
    tip,
    left,
    right,
  }
}

export function arrowPath(from: Point, to: Point, width: number, naturalSize: Size): string | null {
  return arrowGeometry(from, to, width, naturalSize)?.path ?? null
}

export function arrowBounds(from: Point, to: Point, width: number, naturalSize: Size): Rect | null {
  return arrowGeometry(from, to, width, naturalSize)?.bounds ?? null
}

export function labelOutlineWidth(size: number): number {
  return size / 7
}

export function labelFont(size: number): string {
  return `${LABEL_FONT_WEIGHT} ${size}px ${LABEL_FONT_FAMILY}`
}

export type TextMeasure = {
  width: number
  ascent: number
  descent: number
}

function defaultMeasure(text: string, size: number): TextMeasure {
  let width = 0

  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0

    width += code > 0x1100 ? size : size * 0.6
  }

  return {
    width: Math.max(size * 0.6, width),
    ascent: size * 0.85,
    descent: size * 0.22,
  }
}

export function positionTextLabel({
  anchor,
  text: rawText,
  size: baseSize,
  color,
  outline,
  naturalSize,
  id,
  measure = defaultMeasure,
}: {
  anchor: Point
  text: string
  size: number
  color: string
  outline: string
  naturalSize: Size
  id: number
  measure?: (text: string, size: number) => TextMeasure
}): TextMark | null {
  const text = rawText.trim()

  if (!text) return null

  const unscaled = measure(text, baseSize)
  const unscaledHeight = unscaled.ascent + unscaled.descent
  const basePad = labelOutlineWidth(baseSize) + 2
  const scale = Math.min(
    1,
    naturalSize.width / Math.max(1, unscaled.width + basePad),
    naturalSize.height / Math.max(1, unscaledHeight + basePad),
  )
  const size = Math.max(8, baseSize * scale)
  const metrics = measure(text, size)
  const pad = labelOutlineWidth(size) / 2
  const width = metrics.width + pad * 2
  const top = metrics.ascent + pad
  const bottom = metrics.descent + pad
  const x = Math.max(pad, Math.min(anchor.x, naturalSize.width - metrics.width - pad))
  const y = Math.max(top, Math.min(anchor.y + top, naturalSize.height - bottom))

  return {
    kind: 'text',
    id,
    x,
    y,
    text,
    size,
    color,
    outline,
    bounds: { x: x - pad, y: y - top, width, height: top + bottom },
  }
}
