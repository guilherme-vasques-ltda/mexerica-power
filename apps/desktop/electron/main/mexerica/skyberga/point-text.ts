// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Finds words in the window in front, on this Mac, and points at them. Nothing leaves the computer
// and nothing is clicked. When it cannot, the request goes on to the conversation.
import { randomUUID } from 'node:crypto'

import { pointTextOps } from './point-text-ink.ts'
import { sameSurface } from './safety-gate.ts'
import { effectiveQuickSettings } from './settings-wire.ts'
import { findWhere, parseWhere } from './where.ts'

import type { createDesktopSession } from './desktop-session.ts'
import type { OcrLabel } from './label-match.ts'
import type { SurfaceIdentity } from './safety-gate.ts'

/** Long enough to find the words and move the hand there. */
export const POINT_MS = 6000

type Core = Pick<
  NonNullable<ReturnType<typeof createDesktopSession>>,
  'controller' | 'current' | 'ink' | 'lookInFront' | 'ocr' | 'runtime' | 'values'
>

export async function pointAtText(
  core: Core,
  text: string,
  annotation?: {
    allowed: () => boolean
    expected: SurfaceIdentity
    frame: OcrLabel['rect']
    labels: readonly OcrLabel[]
    hud?: () => OcrLabel['rect'] | null
    note?: string
  },
): Promise<boolean> {
  const asked = parseWhere(text)
  const grant = asked && core.controller.grant()
  const allowed = () => {
    const quick = effectiveQuickSettings(core.values())

    return (
      !!grant &&
      (annotation?.allowed() ?? true) &&
      quick.enabled &&
      quick.instant &&
      quick.ink &&
      core.current(grant)
    )
  }

  if (!asked || !grant || grant.mode === 'background' || !allowed()) return false
  const signal = core.controller.signalFor(grant)
  const front = signal && (await core.lookInFront(signal))

  if (!front || !allowed()) return false
  const admitted = core.runtime.checkCapture(grant, front)

  if (
    admitted.kind !== 'allowed' ||
    (annotation && !sameSurface(admitted.surface, annotation.expected))
  )
    return false
  // The permission or the window may go away while the Mac is reading.
  const look = async () => {
    const seen = await core.lookInFront(signal)

    if (!seen || !allowed()) return null
    const now = core.runtime.checkCapture(grant, seen)

    const before = annotation?.frame
    const current = seen.windowFrame
    const unchanged =
      !before ||
      (before.x === current?.x &&
        before.y === current.y &&
        before.width === current.width &&
        before.height === current.height)

    return unchanged && now.kind === 'allowed' && sameSurface(admitted.surface, now.surface)
      ? seen
      : null
  }
  const still = async () => (await look()) !== null
  const search = annotation ? { ...asked, whole: true } : asked
  const read = async (accurate: boolean) => {
    const reading = await core.ocr(admitted.surface, signal, still, accurate)

    return reading.ok ? findWhere(reading.labels, search) : null
  }

  // "Mostra…" may be about anything else, so it does not wait for the slower reading.
  if (annotation && !(await still())) return false

  const found =
    (annotation && findWhere(annotation.labels, search)) ??
    (await read(false)) ??
    (asked.whole || !(await still()) ? null : await read(true))
  const frame = found && (await look())?.windowFrame

  if (!found || !frame) return false
  const turnId = randomUUID()
  const ticket = await core.ink.issue(grant, turnId, annotation?.note ? 'written-guide' : 'guide')

  if (ticket?.windowId !== admitted.surface.windowId || !allowed()) return false
  const ops = pointTextOps(found, frame, ticket.frameSize, asked.circle, {
    annotate: Boolean(annotation),
    controls: annotation?.labels,
    hud: annotation?.hud?.(),
    writtenNote: annotation?.note,
  })

  if (!ops.length) return false
  const drawn = await core.ink.submit({ ...ticket, ops }, grant, turnId, POINT_MS)

  if (annotation?.note && drawn.ok && drawn.drawnIds.length !== ops.length) {
    await core.ink.clear('session', ticket.frameId)

    return false
  }

  return drawn.ok && drawn.drawnIds.length > 0
}
