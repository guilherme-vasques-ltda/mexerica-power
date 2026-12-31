// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a pause does to work in several steps: what the server hears while the person holds it, that
// it heard of it after Continue, what becomes of a field it cut and what a send after it still takes.
import { isDeepStrictEqual } from 'node:util'

import { toolDone } from '../../skyberga/live/live-transport.ts'
import { pauseError } from './session-admission.ts'
import { pauseFor } from './step-evidence.ts'
import { isMessage, otherTab } from './step-tab.ts'
import { sameSurface } from './surface-policy.ts'
import { opens } from './work-step.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { WorkReport } from './step-left.ts'
import type { createStepHands } from './step-hands.ts'
import type { Shown } from './step-place.ts'
import type { Sight } from './window-view.ts'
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

type Hands = Pick<ReturnType<typeof createStepHands>, 'run' | 'look' | 'readsBack'> & {
  work: Pick<SkybergaWork, 'checkpoint' | 'pausedByPerson'>
}

/** Whether fields show their whole texts, in the window, page and tab they were typed in. */
async function showWhole(
  { look }: Pick<Hands, 'look'>,
  grant: SkybergaGrant,
  signal: AbortSignal,
  { window, tab }: Pick<Shown, 'window' | 'tab'>,
  fields: (sight: Sight) => readonly WorkStep[],
) {
  const sight = await look(grant, signal).catch(() => null)

  return (
    !!sight &&
    sameSurface(sight.window, window) &&
    sight.window.site === window.site &&
    !otherTab(tab, sight.tab, true) &&
    !!(await sight.holds?.(fields(sight), grant.generation))
  )
}

type Held = {
  steps: readonly WorkStep[]
  grant: SkybergaGrant
  report: WorkReport
  /** How many steps were over at the last pause. */
  heldAt?: number
}

const sameField = (a: WorkStep, b: WorkStep) =>
  a.selector?.role === b.selector?.role && a.selector?.redactedLabel === b.selector?.redactedLabel

/**
 * What was typed before the pause and the send at `index` still takes: each field's last text. A
 * field named for a search, as "Search address", is one of them. A search box by its role is not.
 */
function typedBefore({ steps, heldAt = 0 }: Held, index: number, own?: Sight['own']) {
  const from =
    steps.findLastIndex((step, at) => at < index && (opens(step) || step.ends === 'send')) + 1
  const typedAgain = (field: WorkStep, at: number) =>
    steps
      .slice(at + 1, index)
      .some((later) => later.step?.action === 'type_text' && sameField(field, later))

  return steps
    .slice(from, heldAt)
    .filter(
      (step, at) =>
        step.step?.action === 'type_text' &&
        step.selector?.role !== 'AXSearchField' &&
        !own?.(step) &&
        !typedAgain(step, from + at),
    )
}

/**
 * Whether what the send at `index` would take may no longer be what was written: the draft of a
 * message, or a field of a form typed before a pause. A message is asked its draft only, as an
 * address may turn into a tag as it is typed. Where nothing can be read back, so is a form.
 */
export async function changedBeforeSend(
  hands: Pick<Hands, 'look' | 'readsBack'> &
    Pick<ReturnType<typeof createStepHands>, 'matchesDraft'> & {
      work: Pick<SkybergaWork, 'paused'>
    },
  job: Held,
  index: number,
  { paused, signal, place }: { paused: boolean; signal: AbortSignal; place: Shown | null },
) {
  const step = job.steps[index]!

  delete job.report.fieldsBeforePause
  if (job.grant.mode !== 'act' || !place) return false
  const draft =
    paused || job.steps[index - 1]?.step?.action !== 'type_text' ? place.draft : undefined

  if (draft && !(await hands.matchesDraft(step, job.grant, signal, place))) return true
  if (!hands.readsBack || isMessage(step) || !typedBefore(job, index).length) return false
  // The draft of the message was just asked about.
  const fields = (sight: Sight) =>
    typedBefore(job, index, sight.own).filter(
      (field) => !draft || !isDeepStrictEqual(sight.draft?.(field), draft),
    )

  const held = await showWhole(hands, job.grant, signal, place, fields)

  // A reading a pause cut proves nothing: it is made again after Continue.
  if (!held && !hands.work.paused()) job.report.fieldsBeforePause = true

  return !held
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
  const field = () => [step]

  for (;;) {
    const go = await hands.work.checkpoint(grant, signal)

    if (!go) return result
    const whole = await showWhole(hands, go.grant, signal, typed, field)
    const after = await hands.work.checkpoint(go.grant, signal)

    if (!after) return result
    // Paused again while it was read: what was read may be of something else by now.
    if (after.grant.generation === go.grant.generation)
      return whole ? { ...result, outcome: toolDone } : result
    grant = go.grant
  }
}

/** A lost connection is not a pause: the work goes on by itself. */
export function noteHeld<Job extends { report: WorkReport; heldAt?: number }>(
  job: Job,
  snapshot: Snapshot,
): Job {
  if (snapshot.state === 'paused_human' && snapshot.pauseReason !== 'disconnected') {
    job.report.resumed = true
    job.heldAt = job.report.steps.length
  }

  return job
}
