// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { inkMatchesPresentation } from '../../../../../../packages/skyberga/src/ink-presentation.ts'
import { INK_LIMITS, validateInkRequest } from '../../../../../../packages/skyberga/src/v1.5.ts'
import { createInkController } from './ink-controller.ts'
import { sameGrant, sameSurface } from './safety-gate.ts'

import type { InkPresentation } from '../../../../../../packages/skyberga/src/ink-presentation.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { InkOverlayOp, InkScreenRect } from './ink-geometry.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

const FRAME_MS = 8000
const INK_MS = 2000

export type InkSurface = SurfaceIdentity & { bounds: InkScreenRect; displayId: string }
export type InkWindow = Pick<InkSurface, 'appPid' | 'windowId' | 'bounds'>
type Ack = { ok: boolean; drawnIds: string[]; erased: number; cleared: number }
export function readInkAck(reply: Record<string, unknown>): Ack {
  return {
    ok: reply.ok === true,
    drawnIds: Array.isArray(reply.drawnIds)
      ? reply.drawnIds.filter((value: unknown): value is string => typeof value === 'string')
      : [],
    erased: typeof reply.erased === 'number' ? reply.erased : 0,
    cleared: typeof reply.cleared === 'number' ? reply.cleared : 0,
  }
}

type Frame = {
  grant: SkybergaGrant
  turnId: string
  surface: InkSurface
  expiresAt: number
  presentation: InkPresentation
  /** How long the drawing stays. */
  holdMs?: number
  ticket: { frameId: string; windowId: number; frameSize: { width: number; height: number } }
}
const denied = { ok: false, error: 'ink_target_not_allowed' } as const
const undrawn = { ok: false, drawnIds: [], erased: 0, cleared: 0 }

export function createBotInk(options: {
  /** A new look at the window each time, waited for without holding the process. */
  surface: (grant: SkybergaGrant) => Promise<InkSurface | null> | InkSurface | null
  overlay: {
    watchInk: (frameId: string, window: InkWindow) => Promise<boolean>
    onInkLoss: (listener: (id?: string) => void) => () => void
    ink: (
      ops: readonly InkOverlayOp[],
      displayId: string,
      window: InkWindow,
      frameId: string,
    ) => Promise<Ack>
    clearInk: (reason: 'user' | 'stop' | 'session') => Promise<{ cleared: number }>
  }
  now?: () => number
  enabled: (grant: SkybergaGrant) => boolean
}) {
  const now = options.now ?? (() => performance.now())
  let frame: Frame | undefined
  let pending = false
  let epoch = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let visible = false
  const listeners = new Set<(drawn: boolean) => void>()
  const updateVisible = (drawn: boolean) => {
    if (visible === drawn) return
    visible = drawn
    for (const listen of listeners) listen(drawn)
  }

  async function observe(grant: SkybergaGrant) {
    try {
      return await options.surface(grant)
    } catch {
      return null
    }
  }
  /** Whether this is still the drawing in course, over the window it was asked for. */
  const valid = async (candidate: Frame, grant: SkybergaGrant) => {
    const live = () =>
      frame === candidate && now() < candidate.expiresAt && sameGrant(candidate.grant, grant)

    if (!live()) return false
    const next = await observe(grant)
    const before = candidate.surface

    return (
      live() &&
      !!next &&
      sameSurface(before, next) &&
      before.displayId === next.displayId &&
      before.bounds.x === next.bounds.x &&
      before.bounds.y === next.bounds.y &&
      before.bounds.width === next.bounds.width &&
      before.bounds.height === next.bounds.height
    )
  }
  /** Looks again while the drawing is up, one look at a time. */
  const watch = (candidate: Frame, deadline = Infinity) => {
    let looking = false

    clearInterval(timer)
    timer = setInterval(() => {
      if (frame !== candidate) return
      if (now() >= deadline) return void clear('session')
      if (looking) return
      looking = true
      void valid(candidate, candidate.grant).then((still) => {
        looking = false
        if (!still && frame === candidate) void clear('session')
      })
    }, 300)
    timer.unref()
  }
  const controller = createInkController({
    facts: () => ({
      enabled: !!frame,
      paused: false,
      screenLocked: false,
      protectedApp: false,
      ownHud: false,
      activeGrant: frame?.grant ?? null,
      windowBounds: frame?.surface.bounds ?? null,
    }),
    overlay: {
      ink: async (ops) => {
        const current = frame

        return current && (await valid(current, current.grant))
          ? options.overlay.ink(
              ops.map((op) =>
                'ttlMs' in op
                  ? { ...op, presentation: current.presentation, ttlMs: current.holdMs ?? INK_MS }
                  : op,
              ),
              current.surface.displayId,
              current.surface,
              current.ticket.frameId,
            )
          : undrawn
      },
      clearInk: (reason) => options.overlay.clearInk(reason),
    },
  })

  async function clear(reason: 'user' | 'stop' | 'session') {
    const previous = frame

    epoch++
    frame = undefined
    clearInterval(timer)
    timer = undefined
    updateVisible(false)
    if (previous) return controller.clear(reason)

    return { cleared: 0 }
  }
  const offLoss = options.overlay.onInkLoss((id) => {
    if (frame && (id === undefined || id === frame.ticket.frameId)) void clear('session')
  })

  return {
    async issue(
      grant: SkybergaGrant,
      turnId: string,
      presentation: InkPresentation = 'suggestion',
    ) {
      if (pending) return null
      pending = true
      try {
        const last = frame

        if (
          presentation === 'suggestion' &&
          last &&
          last.presentation !== 'suggestion' &&
          now() < last.expiresAt
        )
          return null
        if (
          last?.turnId === turnId &&
          last.presentation === presentation &&
          (await valid(last, grant))
        )
          return last.ticket
        const clearing = clear('session')
        const generation = epoch

        await clearing
        if (epoch !== generation) return null
        const surface = await observe(grant)

        if (epoch !== generation) return null
        const width = Math.round(surface?.bounds.width ?? 0)
        const height = Math.round(surface?.bounds.height ?? 0)

        if (
          !surface ||
          width < 1 ||
          height < 1 ||
          width > INK_LIMITS.maxFrameDimension ||
          height > INK_LIMITS.maxFrameDimension
        )
          return null
        const ticket = {
          frameId: randomUUID().replaceAll('-', ''),
          windowId: surface.windowId,
          frameSize: { width, height },
        }

        const candidate = {
          grant,
          turnId,
          ticket,
          surface,
          presentation,
          expiresAt: now() + FRAME_MS,
        }

        frame = candidate
        watch(candidate)
        if (
          !(await options.overlay.watchInk(ticket.frameId, surface)) ||
          !(await valid(candidate, grant))
        ) {
          if (frame === candidate) await clear('session')

          return null
        }

        return ticket
      } finally {
        pending = false
      }
    },
    async submit(request: unknown, grant: SkybergaGrant, turnId: string, holdMs = INK_MS) {
      const candidate = frame
      const input = validateInkRequest(request)

      if (!candidate || candidate.turnId !== turnId || pending || !input.ok) return denied
      if (!inkMatchesPresentation(input.request.ops, candidate.presentation)) return denied
      if (input.request.ops.some((op) => 'keep' in op && op.keep)) return denied
      const { ticket } = candidate
      const { frameId, windowId, frameSize } = input.request

      if (
        frameId !== ticket.frameId ||
        windowId !== ticket.windowId ||
        frameSize?.width !== ticket.frameSize.width ||
        frameSize.height !== ticket.frameSize.height
      )
        return denied
      pending = true
      try {
        if (!(await valid(candidate, grant))) {
          if (frame === candidate) await clear('session')

          return denied
        }
        const deadline = now() + holdMs

        candidate.holdMs = holdMs
        candidate.expiresAt = Math.max(candidate.expiresAt, deadline)
        watch(candidate, deadline)
        const result = await controller.submit(request, grant)

        if (!(await valid(candidate, grant))) {
          if (frame === candidate) await clear('session')

          return denied
        }
        if (result.ok && (result.drawnIds.length || result.cleared))
          updateVisible(result.drawnIds.length > 0)

        return result
      } finally {
        pending = false
      }
    },
    clear,
    dispose() {
      offLoss()

      return clear('stop')
    },
    subscribe(listener: (drawn: boolean) => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    supported: options.enabled,
  }
}
