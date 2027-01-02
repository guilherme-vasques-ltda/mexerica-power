// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 360] -- Keep all 15 ink verb geometry mappers in one pure module. */
// Pure coordinate conversion and target-rect resolution for contract 1.5 ink operations.
import { INK_LIMITS } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { InkPresentation } from '../../../../../../packages/skyberga/src/ink-presentation.ts'
import type { InkErrorCode, InkOp, InkPoint } from '../../../../../../packages/skyberga/src/v1.5.ts'

export type InkScreenRect = { x: number; y: number; width: number; height: number }
export type InkTargetResolver = (
  targetRef: string,
) => { bounds: InkScreenRect; allowed: boolean } | null

type InkOverlayBase = {
  id: string
  color: string
  keep: boolean
  ttlMs: number
  presentation?: InkPresentation
}

export type InkOverlayOp =
  | (InkOverlayBase & { op: 'box' | 'ellipse'; rect: InkScreenRect; label?: string; icon?: string })
  | (InkOverlayBase & {
      op: 'circle'
      x: number
      y: number
      r: number
      label?: string
      icon?: string
    })
  | (InkOverlayBase & { op: 'line'; x1: number; y1: number; x2: number; y2: number; width: number })
  | (InkOverlayBase & {
      op: 'arrow'
      x1: number
      y1: number
      x2: number
      y2: number
      label?: string
      width: number
      straight: boolean
    })
  | (InkOverlayBase & {
      op: 'stroke' | 'pen' | 'marker'
      points: InkPoint[]
      width: number
      speed?: number
    })
  | (InkOverlayBase & {
      op: 'step'
      k: number
      x: number
      y: number
      label?: string
      icon?: string
    })
  | (InkOverlayBase & {
      op: 'label' | 'text' | 'card' | 'answer'
      x: number
      y: number
      text: string
      icon?: string
    })
  | { op: 'erase'; id?: string; rect?: InkScreenRect }
  | { op: 'clear' }

type FrameBox = { width: number; height: number }
type ResolveRes = { ok: true; wire: InkOverlayOp } | { ok: false; error: InkErrorCode }

const DEFAULT_COLOR = 'orange'
const ARROW_OFFSET_PT = 48

const mapPoint = (pt: InkPoint, frame: FrameBox, bounds: InkScreenRect): InkPoint => ({
  x: bounds.x + (pt.x / frame.width) * bounds.width,
  y: bounds.y + (pt.y / frame.height) * bounds.height,
})

const mapRect = (
  r: { x: number; y: number; w: number; h: number },
  frame: FrameBox,
  bounds: InkScreenRect,
): InkScreenRect => ({
  x: bounds.x + (r.x / frame.width) * bounds.width,
  y: bounds.y + (r.y / frame.height) * bounds.height,
  width: (r.w / frame.width) * bounds.width,
  height: (r.h / frame.height) * bounds.height,
})

function arrowForTarget(
  target: InkScreenRect,
  from?: InkPoint,
): { start: InkPoint; end: InkPoint } {
  const cx = target.x + target.width / 2
  const cy = target.y + target.height / 2
  const start = from ?? {
    x: Math.max(0, target.x - ARROW_OFFSET_PT),
    y: Math.max(0, cy - ARROW_OFFSET_PT / 2),
  }
  const dx = cx - start.x
  const dy = cy - start.y

  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
    return { start: { x: target.x - ARROW_OFFSET_PT, y: cy }, end: { x: target.x, y: cy } }
  }
  const sx = dx !== 0 ? target.width / 2 / Math.abs(dx) : Infinity
  const sy = dy !== 0 ? target.height / 2 / Math.abs(dy) : Infinity
  const t = Math.min(sx, sy, 1)

  return { start, end: { x: cx - dx * t, y: cy - dy * t } }
}

/** Resolves one validated InkOp from frame pixels or `#target` reference into screen-point wire form. */
export function resolveInkOp(
  op: InkOp,
  nextId: (explicit?: string) => string,
  frameSize: FrameBox | undefined,
  bounds: InkScreenRect | null,
  resolveTarget: InkTargetResolver | undefined,
): ResolveRes {
  if (op.op === 'clear') return { ok: true, wire: { op: 'clear' } }
  if (op.op === 'erase') {
    if (op.id !== undefined) return { ok: true, wire: { op: 'erase', id: op.id } }
    if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }

    return {
      ok: true,
      wire: {
        op: 'erase',
        rect: mapRect(
          { x: op.x ?? 0, y: op.y ?? 0, w: op.w ?? 0, h: op.h ?? 0 },
          frameSize,
          bounds,
        ),
      },
    }
  }

  const base: InkOverlayBase = {
    id: nextId(op.id),
    color: op.color ?? DEFAULT_COLOR,
    keep: op.keep === true,
    ttlMs: op.op === 'answer' ? INK_LIMITS.answerTtlMs : INK_LIMITS.defaultTtlMs,
  }
  const lookup = (ref: string): InkScreenRect | null => {
    const resolved = resolveTarget?.(ref)

    return resolved?.allowed ? resolved.bounds : null
  }

  if (op.op === 'box' || op.op === 'ellipse') {
    let rect: InkScreenRect | null = null

    if (op.target) rect = lookup(op.target)
    else if (frameSize && bounds) {
      rect = mapRect({ x: op.x ?? 0, y: op.y ?? 0, w: op.w ?? 0, h: op.h ?? 0 }, frameSize, bounds)
    }
    if (!rect) return { ok: false, error: 'ink_target_not_allowed' }

    return {
      ok: true,
      wire: {
        ...base,
        op: op.op,
        rect,
        ...(op.label ? { label: op.label } : {}),
        ...(op.icon ? { icon: op.icon } : {}),
      },
    }
  }

  if (op.op === 'circle') {
    if (op.target) {
      const rect = lookup(op.target)

      if (!rect) return { ok: false, error: 'ink_target_not_allowed' }

      return {
        ok: true,
        wire: {
          ...base,
          op: 'circle',
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
          r: Math.max(rect.width, rect.height) / 2,
          ...(op.label ? { label: op.label } : {}),
          ...(op.icon ? { icon: op.icon } : {}),
        },
      }
    }
    if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }
    const pt = mapPoint({ x: op.x ?? 0, y: op.y ?? 0 }, frameSize, bounds)
    const scale = Math.min(bounds.width / frameSize.width, bounds.height / frameSize.height)

    return {
      ok: true,
      wire: {
        ...base,
        op: 'circle',
        x: pt.x,
        y: pt.y,
        r: (op.r ?? 1) * scale,
        ...(op.label ? { label: op.label } : {}),
        ...(op.icon ? { icon: op.icon } : {}),
      },
    }
  }

  if (op.op === 'line') {
    if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }
    const p1 = mapPoint({ x: op.x1, y: op.y1 }, frameSize, bounds)
    const p2 = mapPoint({ x: op.x2, y: op.y2 }, frameSize, bounds)

    return {
      ok: true,
      wire: { ...base, op: 'line', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, width: op.width ?? 3 },
    }
  }

  if (op.op === 'arrow') {
    let start: InkPoint
    let end: InkPoint

    if (op.target) {
      const rect = lookup(op.target)

      if (!rect) return { ok: false, error: 'ink_target_not_allowed' }
      const fromPt =
        op.from && frameSize && bounds ? mapPoint(op.from, frameSize, bounds) : undefined

      ;({ start, end } = arrowForTarget(rect, fromPt))
    } else {
      if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }
      start = mapPoint({ x: op.x1 ?? 0, y: op.y1 ?? 0 }, frameSize, bounds)
      end = mapPoint({ x: op.x2 ?? 0, y: op.y2 ?? 0 }, frameSize, bounds)
    }

    return {
      ok: true,
      wire: {
        ...base,
        op: 'arrow',
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        width: op.width ?? 3,
        straight: op.straight === true,
        ...(op.label ? { label: op.label } : {}),
      },
    }
  }

  if (op.op === 'stroke') {
    if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }

    return {
      ok: true,
      wire: {
        ...base,
        op: 'stroke',
        points: op.points.map((pt) => mapPoint(pt, frameSize, bounds)),
        width: op.width ?? 3,
      },
    }
  }

  if (op.op === 'pen' || op.op === 'marker') {
    if (!frameSize || !bounds) return { ok: false, error: 'ink_invalid_op' }
    let cx = op.x
    let cy = op.y
    const points: InkPoint[] = [mapPoint({ x: cx, y: cy }, frameSize, bounds)]

    for (const delta of op.steps) {
      cx += delta.x
      cy += delta.y
      points.push(mapPoint({ x: cx, y: cy }, frameSize, bounds))
    }

    return {
      ok: true,
      wire: {
        ...base,
        op: op.op,
        points,
        width: op.width ?? (op.op === 'marker' ? 14 : 3),
        speed: op.speed,
      },
    }
  }

  if (op.op === 'step') {
    let pt: InkPoint | null = null

    if (op.target) {
      const rect = lookup(op.target)

      if (rect) pt = { x: rect.x, y: rect.y }
    } else if (frameSize && bounds) {
      pt = mapPoint({ x: op.x ?? 0, y: op.y ?? 0 }, frameSize, bounds)
    }
    if (!pt) return { ok: false, error: 'ink_target_not_allowed' }

    return {
      ok: true,
      wire: {
        ...base,
        op: 'step',
        k: op.k,
        x: pt.x,
        y: pt.y,
        ...(op.label ? { label: op.label } : {}),
        ...(op.icon ? { icon: op.icon } : {}),
      },
    }
  }

  if (op.op !== 'label' && op.op !== 'text' && op.op !== 'card' && op.op !== 'answer') {
    return { ok: false, error: 'ink_invalid_op' }
  }

  let pt: InkPoint | null = null
  const ref = 'target' in op ? op.target : undefined

  if (ref) {
    const rect = lookup(ref)

    if (rect) pt = { x: rect.x, y: rect.y + rect.height + 6 }
  } else if (frameSize && bounds) {
    pt = mapPoint({ x: op.x ?? 0, y: op.y ?? 0 }, frameSize, bounds)
  }
  if (!pt) return { ok: false, error: 'ink_target_not_allowed' }
  const icon = 'icon' in op ? op.icon : undefined

  return {
    ok: true,
    wire: { ...base, op: op.op, x: pt.x, y: pt.y, text: op.text, ...(icon ? { icon } : {}) },
  }
}
