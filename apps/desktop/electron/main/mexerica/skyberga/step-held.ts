// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a pause does to work in several steps: what the server hears while the person holds it, and
// that it heard of it after Continue.
import { pauseError } from './session-admission.ts'
import { pauseFor } from './step-evidence.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { WorkReport } from './step-left.ts'

type Sessions = Pick<SkybergaSessionController, 'grant' | 'snapshot' | 'subscribe'>
type Snapshot = NonNullable<ReturnType<Sessions['snapshot']>>
type Check = (grant: SkybergaGrant) => boolean
/** `usable`: whether Skyberga may answer at all, paused or not. */
export type Checks = { current: Check; usable?: Check }

export const isHeld = (controller: Sessions, grant: SkybergaGrant) =>
  controller.snapshot(grant)?.state === 'paused_human'

/**
 * What `status` says while a pause is held: no session, so nothing starts, that the person holds
 * it, and in which mode. A pause of another kind, as for a password field, says nothing.
 */
export function heldStatus(controller: Sessions, grant: SkybergaGrant) {
  const snapshot = controller.snapshot(grant)

  return snapshot?.state === 'paused_human' && pauseError(snapshot.pauseReason) === 'busy_human'
    ? ({ kind: 'busy_human', status: 409, mode: grant.mode } as const)
    : null
}

/**
 * Waits out a held pause, until `until` at the latest. Then says what a wait may be answered with:
 * the work as it is, only that it is paused, or nothing.
 */
export async function afterHeld(
  controller: Sessions,
  sessionId: string,
  until: number,
  { current, usable = current }: Checks,
): Promise<boolean | 'paused'> {
  const same = () => {
    const grant = controller.grant()

    return grant?.sessionId === sessionId ? grant : null
  }
  const held = () => {
    const grant = same()

    return grant !== null && isHeld(controller, grant)
  }
  const left = until - performance.now()

  if (held() && left > 0) {
    const timer = new AbortController()
    let off = () => {}
    const over = new Promise<void>((resolve) => {
      off = controller.subscribe(() => !held() && resolve())
    })

    await Promise.race([over, pauseFor(left, timer.signal)]).finally(() => {
      off()
      timer.abort()
    })
  }
  const grant = same()

  if (!grant) return false

  if (!isHeld(controller, grant)) return current(grant)

  // Turned off while it was paused: nothing is told about it.
  return usable(grant) && 'paused'
}

/** Whether how it ended is all there is to tell. What failed or is in doubt waits for the screen. */
export const isOver = ({ status }: WorkReport) =>
  status === 'done' || status === 'cancelled' || status === 'stopped'

/**
 * While paused only what already happened is told: no screen, and nothing to go on with. Work that
 * is over, as after Esc in the countdown, says how it ended: nothing of it comes with Continue.
 */
export function heldReport({ resumed: _resumed, ...report }: WorkReport): WorkReport {
  return { ...report, status: isOver(report) ? report.status : 'paused', screen: null, left: [] }
}

/** A lost connection is not a pause: the work goes on by itself. */
export function noteHeld<Job extends { report: WorkReport }>(job: Job, snapshot: Snapshot): Job {
  if (snapshot.state === 'paused_human' && snapshot.pauseReason !== 'disconnected')
    job.report.resumed = true

  return job
}
