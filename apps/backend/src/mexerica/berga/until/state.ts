// Every write to a repeating step goes through here: it lands only if the step
// is still where it was read, so racing workers and a Stop never cross.
import { stopTask, stepField } from '../dispatch-deps'
import { isBusy } from '../dispatch-idle'
import { bergaRequests, clip, isLive, LIMITS } from '../dispatch-store'
import { isCrashed } from '../run-crash'

import { UNTIL_LIMITS } from './types'

import type { BergaRequestDoc, BergaStepStatus, StoredStep } from '../dispatch-store'
import type { UntilEnd } from './types'

type Fields = Record<string, unknown>

export async function moveRepeat(
  doc: BergaRequestDoc,
  step: StoredStep,
  change: { set: Fields; unset?: string[]; where?: Fields },
) {
  const field = (name: string) => stepField(step.index, name)
  const named = (fields: Fields) =>
    Object.fromEntries(Object.entries(fields).map(([name, value]) => [field(name), value]))
  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      status: 'running',
      [field('sessionId')]: step.sessionId,
      [field('status')]: step.status,
      [field('repeat.phase')]: step.repeat?.phase,
      [field('repeat.attempts')]: { $size: step.repeat?.attempts.length ?? 0 },
      [field('methodWait.receipt')]: step.methodWait?.receipt ?? { $exists: false },
      [field('methodResumeAt')]: step.methodResumeAt ?? { $exists: false },
      ...change.where,
    },
    {
      $set: { ...named(change.set), updatedAt: new Date() },
      ...(change.unset?.length
        ? { $unset: Object.fromEntries(change.unset.map((name) => [field(name), ''])) }
        : {}),
    },
  )

  return result.modifiedCount > 0
}

/** The path of the attempt under way. */
export const attemptField = (step: StoredStep, name: string) =>
  `repeat.attempts.${String((step.repeat?.attempts.length ?? 1) - 1)}.${name}`

/** The server's own words, for a client that does not know `until`. */
function endReason(step: StoredStep, end: UntilEnd) {
  const tried = `after ${String(step.repeat?.attempts.length ?? 0)} of ${String(step.until?.maxAttempts ?? 0)} attempts`
  const reasons: Record<UntilEnd, string> = {
    met: '',
    attempts: `The checks still fail ${tried}. It needs your guidance.`,
    time: `The time limit was reached ${tried}, before the checks passed.`,
    cost: `The cost limit was reached ${tried}, before the checks passed.`,
    cost_unknown: `It stopped ${tried}: the cost could not be measured, so no other attempt may start.`,
    unreadable: `It stopped ${tried}: the checks on GitHub could not be read.`,
    cancelled: 'Stopped in the job. It does not start again by itself.',
    gave_up: `The Bot stopped ${tried} and needs your guidance.`,
  }

  return reasons[end]
}

const END_STATUS: Partial<Record<UntilEnd, BergaStepStatus>> = { met: 'done', cancelled: 'stopped' }

const SELF_ENDED: ReadonlySet<UntilEnd> = new Set(['met', 'cancelled', 'gave_up'])

/** Closes the repetition for good, then stops what is still running of it. */
export async function endRepeat(
  doc: BergaRequestDoc,
  step: StoredStep,
  end: UntilEnd,
  set: Fields = {},
  where?: Fields,
) {
  const reason = endReason(step, end)
  const ended = await moveRepeat(doc, step, {
    set: {
      status: END_STATUS[end] ?? 'blocked',
      finishedAt: new Date(),
      'repeat.end': end,
      ...(reason ? { reason } : {}),
      ...set,
    },
    unset: ['reasonCode', 'crashedAt', ...(reason ? [] : ['reason'])],
    ...(where ? { where } : {}),
  })

  if (!ended) return false
  // The Bot closed the attempt itself, or a person stopped the Task: nothing of ours is left to stop.
  if (!step.prepared || SELF_ENDED.has(end) || !(await isBusy(doc, step).catch(() => true)))
    return true
  const unconfirmed = await stopTask(doc, step)

  if (unconfirmed)
    await bergaRequests().updateOne(
      { _id: doc._id, [stepField(step.index, 'repeat.end')]: end },
      {
        $set: {
          [stepField(step.index, 'repeat.stopUnconfirmed')]: true,
          [stepField(step.index, 'reason')]: clip(`${reason} ${unconfirmed}`, LIMITS.reason),
        },
      },
    )

  return true
}

/** The time limit holds whatever the step is doing, a pause or a question included. */
export async function endIfOverdue(doc: BergaRequestDoc, step: StoredStep) {
  const deadline = step.repeat?.deadlineAt

  if (!deadline || deadline.getTime() > Date.now() || !(isLive(step) || isCrashed(step)))
    return false

  return endRepeat(doc, step, 'time')
}

export const clipAttempt = (summary: string) => clip(summary, UNTIL_LIMITS.attemptSummary)
