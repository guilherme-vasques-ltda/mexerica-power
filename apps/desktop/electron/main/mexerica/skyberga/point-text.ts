// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds words in the window in front, on this Mac, and points at them. Nothing leaves the computer
// and nothing is clicked. When it cannot, the request goes on to the conversation.
import { randomUUID } from 'node:crypto'

import { pointOps } from '../../skyberga/live/live-point.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { findWhere, parseWhere } from './where.ts'

import type { InkOp } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { createDesktopSession } from './desktop-session.ts'

/** Long enough to read the arrow and move the hand there. */
export const POINT_MS = 6000
const PADDING = 6

type Core = Pick<
  NonNullable<ReturnType<typeof createDesktopSession>>,
  'controller' | 'current' | 'ink' | 'lookInFront' | 'ocr' | 'runtime' | 'values'
>

export async function pointAtText(core: Core, text: string): Promise<boolean> {
  const asked = parseWhere(text)
  const grant = asked && core.controller.grant()
  const allowed = () => {
    const quick = effectiveQuickSettings(core.values())

    return !!grant && quick.enabled && quick.instant && quick.ink && core.current(grant)
  }

  if (!asked || !grant || grant.mode === 'background' || !allowed()) return false
  const signal = core.controller.signalFor(grant)
  const front = signal && (await core.lookInFront(signal))

  if (!front || !allowed()) return false
  const admitted = core.runtime.checkCapture(grant, front)

  if (admitted.kind !== 'allowed') return false
  // The permission or the window may go away while the Mac is reading.
  const look = async () => {
    const seen = await core.lookInFront(signal)

    if (!seen || !allowed()) return null
    const now = core.runtime.checkCapture(grant, seen)

    return now.kind === 'allowed' && sameSurface(admitted.surface, now.surface) ? seen : null
  }
  const still = async () => (await look()) !== null
  const read = async (accurate: boolean) => {
    const reading = await core.ocr(admitted.surface, signal, still, accurate)

    return reading.ok ? findWhere(reading.labels, asked) : null
  }
  // "Mostra…" may be about anything else, so it does not wait for the slower reading.
  const found = (await read(false)) ?? (asked.whole || !(await still()) ? null : await read(true))
  const frame = found && (await look())?.windowFrame

  if (!found || !frame) return false
  const turnId = randomUUID()
  const ticket = await core.ink.issue(grant, turnId)

  if (!ticket || ticket.windowId !== admitted.surface.windowId) return false
  const ops = found.flatMap(({ text: note, rect }) => {
    const [box, arrow] = pointOps(
      {
        x: rect.x - frame.x - PADDING,
        y: rect.y - frame.y - PADDING,
        width: rect.width + PADDING * 2,
        height: rect.height + PADDING * 2,
      },
      ticket.frameSize,
      Array.from(note).slice(0, 40).join(''),
    ) as [InkOp & { op: 'box' }, InkOp]

    return [asked.circle ? { ...box, op: 'ellipse' as const } : box, arrow]
  })
  const drawn = await core.ink.submit({ ...ticket, ops }, grant, turnId, POINT_MS)

  return drawn.ok
}
