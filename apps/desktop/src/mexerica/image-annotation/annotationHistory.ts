// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import type { AnnotationHistory, Mark, Point } from './annotationModel.ts'

export const EMPTY_HISTORY: AnnotationHistory = { marks: [], past: [] }

export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy

  if (lenSq === 0) return Math.hypot(point.x - a.x, point.y - a.y)
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq))

  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

export function hitTestMark(mark: Mark, point: Point, tolerance = 8): boolean {
  if (mark.kind === 'text') {
    const { bounds } = mark

    return (
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.width + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.height + tolerance
    )
  }

  const threshold = mark.width / 2 + tolerance

  if (mark.kind === 'arrow') return distanceToSegment(point, mark.from, mark.to) <= threshold
  const pts = mark.points

  if (pts.length === 0) return false
  if (pts.length === 1) return Math.hypot(point.x - pts[0]!.x, point.y - pts[0]!.y) <= threshold

  for (let i = 1; i < pts.length; i++) {
    if (distanceToSegment(point, pts[i - 1]!, pts[i]!) <= threshold) return true
  }

  return false
}

export function findHitMarkIndex(marks: readonly Mark[], point: Point, tolerance = 8): number {
  return marks.findLastIndex((mark) => hitTestMark(mark, point, tolerance))
}

export function pushMarks(history: AnnotationHistory, next: readonly Mark[]): AnnotationHistory {
  return { marks: next, past: [...history.past, history.marks] }
}

export function undoMarks(history: AnnotationHistory): AnnotationHistory {
  const previous = history.past.at(-1)

  if (!previous) return history

  return { marks: previous, past: history.past.slice(0, -1) }
}

export function clearMarks(history: AnnotationHistory): AnnotationHistory {
  if (history.marks.length === 0) return history

  return { marks: [], past: [...history.past, history.marks] }
}
