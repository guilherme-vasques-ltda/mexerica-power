// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Live points at a control: after `show` highlighted it, the bot ink draws a box around it and an
// arrow carrying the short note. Ink takes the same admitted window as the highlight, so a
// protected app, a paused session or ink turned off gets nothing drawn.
import type {
  InkOp,
  OverlayTarget,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import { drawOps } from './live-draw.ts'
import type { DrawShape } from './live-draw.ts'
import type { createBotInk } from '../../mexerica/skyberga/bot-ink.ts'

type Ink = Pick<ReturnType<typeof createBotInk>, 'issue' | 'submit'>
type Size = { width: number; height: number }

/** How far, in window points, the arrow starts from the control it points at. */
const REACH = 90
/** Long enough to read the note and find the spot. */
const HOLD_MS = 6000
const clamp = (value: number, max: number) => Math.round(Math.min(Math.max(value, 0), max))

/** The box and the arrow with its note, in the ink frame of the window the control is in. */
export function pointOps(
  control: OverlayTarget['semantic']['relativeBounds'],
  frame: Size,
  note: string,
): InkOp[] {
  const x = clamp(control.x, frame.width - 1)
  const y = clamp(control.y, frame.height - 1)
  const w = Math.max(1, clamp(control.width, frame.width - x))
  const h = Math.max(1, clamp(control.height, frame.height - y))
  const cy = Math.round(y + h / 2)
  const fromLeft = x >= REACH || x + w + REACH > frame.width
  const tip = fromLeft ? x : x + w

  return [
    { op: 'box', x, y, w, h },
    {
      op: 'arrow',
      x1: clamp(fromLeft ? x - REACH : x + w + REACH, frame.width),
      y1: clamp(cy - REACH / 2, frame.height),
      x2: tip,
      y2: cy,
      ...(note && { label: note }),
    },
  ]
}

/** The parts of a session snapshot pointing reads. */
export type LivePointSeen = {
  sessionId: string
  generation: number
  state: string
  activity: string
  overlay: OverlayTarget | null
}

/**
 * Draws for one Live `show` with a note. It keeps the control the session controller last
 * highlighted; `forget` drops it before a new show, so the arrow never lands on an older one.
 */
export function createLivePoint(options: {
  ink: Ink
  sessions: { subscribe: (listener: (snapshot: LivePointSeen) => void) => () => void }
}) {
  let shown: (Pick<LivePointSeen, 'sessionId' | 'generation'> & { target: OverlayTarget }) | null =
    null
  const off = options.sessions.subscribe((snapshot) => {
    if (snapshot.state === 'observing' && snapshot.activity === 'highlighting' && snapshot.overlay)
      shown = {
        sessionId: snapshot.sessionId,
        generation: snapshot.generation,
        target: snapshot.overlay,
      }
  })

  async function put(
    grant: SkybergaGrant,
    turnId: string,
    ops: (ticket: NonNullable<Awaited<ReturnType<Ink['issue']>>>) => InkOp[] | null,
  ) {
    const ticket = await options.ink.issue(grant, turnId)
    const drawing = ticket && ops(ticket)

    if (!ticket || !drawing) return false
    const { frameId, windowId, frameSize } = ticket
    const result = await options.ink.submit(
      { frameId, windowId, frameSize, ops: drawing },
      grant,
      turnId,
      HOLD_MS,
    )

    return result.ok
  }

  return {
    forget() {
      shown = null
    },
    dispose: off,
    draw: async (grant: SkybergaGrant, note: string, turnId: string) => {
      const seen = shown
      const target =
        seen && seen.sessionId === grant.sessionId && seen.generation === grant.generation
          ? seen.target
          : null

      if (!target) return false

      return put(grant, turnId, ({ windowId, frameSize }) =>
        windowId === target.windowId
          ? pointOps(target.semantic.relativeBounds, frameSize, note)
          : null,
      )
    },
    /** Free drawing on the window in front. */
    sketch: (grant: SkybergaGrant, shapes: readonly DrawShape[], turnId: string) =>
      put(grant, turnId, ({ frameSize }) => drawOps(shapes, frameSize)),
  }
}
