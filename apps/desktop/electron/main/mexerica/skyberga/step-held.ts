// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a pause does to work in several steps: what the server hears while the person holds it, that
// it heard of it after Continue, and what becomes of a field it cut.
import { toolDone } from '../../skyberga/live/live-transport.ts'
import { pauseFor } from './step-evidence.ts'
import { otherTab } from './step-tab.ts'
import { sameSurface } from './surface-policy.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { WorkReport } from './step-left.ts'
import type { createStepHands } from './step-hands.ts'
import type { Shown } from './step-place.ts'
import type { SkybergaWork } from './work.ts'
import type { WorkStep } from './work-step.ts'

type Sessions = Pick<SkybergaSessionController, 'grant' | 'snapshot' | 'subscribe'>
type Snapshot = NonNullable<ReturnType<Sessions['snapshot']>>
type Check = (grant: SkybergaGrant) => boolean
/** `usable`: whether Skyberga may answer at all, paused or not. */
export type Checks = { current: Check; usable?: Check }

export const isHeld = (controller: Sessions, grant: SkybergaGrant) =>
  controller.snapshot(grant)?.state === 'paused_human'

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

type Hands = Pick<ReturnType<typeof createStepHands>, 'run' | 'look' | 'readsBack'> & {
  work: Pick<SkybergaWork, 'checkpoint' | 'pausedByPerson'>
}

/** Whether a field shows the whole text it was given, in the window, page and tab it was typed in. */
async function showsWhole(
  { look }: Hands,
  grant: SkybergaGrant,
  signal: AbortSignal,
  field: WorkStep,
  { window, tab }: Pick<Shown, 'window' | 'tab'>,
) {
  const sight = await look(grant, signal).catch(() => null)

  return (
    !!sight &&
    sameSurface(sight.window, window) &&
    sight.window.site === window.site &&
    !otherTab(tab, sight.tab, true) &&
    !!(await sight.holds?.([field], grant.generation))
  )
}

/**
 * Runs a step. A field the person's pause cut is never typed again: after Continue it is read back,
 * and one that shows the whole text counts as typed. Where nothing can be read back, it stays cut.
 */
export async function runThroughPause(hands: Hands, ...args: Parameters<Hands['run']>) {
  const result = await hands.run(...args)
  const [step, , , signal, place] = args
  let grant = args[1]

  if (
    !hands.readsBack ||
    step.step?.action !== 'type_text' ||
    result.outcome.ok ||
    !result.sent ||
    !place ||
    !hands.work.pausedByPerson()
  )
    return result
  const typed = { window: place.window, tab: result.tab }

  for (;;) {
    const go = await hands.work.checkpoint(grant, signal)

    if (!go) return result
    const whole = await showsWhole(hands, go.grant, signal, step, typed)
    const after = await hands.work.checkpoint(go.grant, signal)

    if (!after) return result
    // Paused again while it was read: what was read may be of something else by now.
    if (after.grant.generation === go.grant.generation)
      return whole ? { ...result, outcome: toolDone } : result
    grant = go.grant
  }
}

/** A lost connection is not a pause: the work goes on by itself. */
export function noteHeld<Job extends { report: WorkReport }>(job: Job, snapshot: Snapshot): Job {
  if (snapshot.state === 'paused_human' && snapshot.pauseReason !== 'disconnected')
    job.report.resumed = true

  return job
}
