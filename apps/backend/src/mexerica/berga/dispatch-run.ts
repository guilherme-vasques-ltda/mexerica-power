import { agentConversations } from '@/lib/agent/db/shared'

import { setStep } from './dispatch-claims'
import { deliverResult, finalStatus } from './dispatch-deliver'
import { stepField, stopTask } from './dispatch-deps'
import { checkStepMethod, holdMethod, stopHeldMethod } from './dispatch-method'
import { parkPaused } from './dispatch-slots'
import { checkProgress, startStep } from './dispatch-step'
import {
  activeDispatch,
  bergaRequests,
  dependenciesOf,
  isAwaitingOutcome,
  isCrashed,
  isLive,
  isSatisfied,
  isSettled,
  LIMITS,
} from './dispatch-store'
import { settleCrashedStep } from './run-crash'
import { endIfOverdue, endRepeat } from './until/state'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

async function expire(doc: BergaRequestDoc) {
  const reason = 'Timed out: the request passed its time limit.'

  for (const step of doc.steps) {
    if (isCrashed(step)) {
      await settleCrashedStep(doc, step)
      continue
    }
    if (isSettled(step)) continue
    if (step.repeat?.attempts.length) {
      await endRepeat(doc, step, 'time')
      continue
    }
    const neverStarted = step.status === 'pending' || Boolean(step.ceilingWait && !step.startedAt)
    const shouldStop = step.prepared && (isLive(step) || isAwaitingOutcome(step))
    const unconfirmed = shouldStop ? await stopTask(doc, step) : undefined

    await setStep(doc, step, [step.status], {
      status: neverStarted ? 'skipped' : 'failed',
      reason: unconfirmed ? `${reason} ${unconfirmed}` : reason,
    })
  }
}

/** Moves one step as far as it can go now; returns whether anything changed. */
async function moveStep(doc: BergaRequestDoc, step: StoredStep, inline = false) {
  if (await endIfOverdue(doc, step)) return true
  const after = dependenciesOf(doc, step)
  const waiting = step.status === 'pending' || step.status === 'starting'
  const atCeiling = step.status === 'waiting' && step.ceilingWait

  if (
    (step.status === 'pending' || step.methodWait || atCeiling) &&
    after.some((dep) => !isSatisfied(dep) && isSettled(dep))
  )
    return setStep(doc, step, [step.status], {
      status: 'skipped',
      reason: 'A step it depends on did not finish.',
    })
  if (step.methodWait) return stopHeldMethod(doc, step)
  if (atCeiling) return false
  if (waiting && after.every(isSatisfied)) return startStep(doc, step, inline)
  if (
    step.status === 'running' ||
    step.status === 'waiting' ||
    isCrashed(step) ||
    isAwaitingOutcome(step)
  )
    return checkProgress(doc, step, inline)

  return false
}

/** While paused, check limits and credentials for work already underway. */
async function checkPausedSteps(doc: BergaRequestDoc, inline = false) {
  let changed = false

  for (const step of doc.steps) {
    if (step.repeat && step.status !== 'pending' && step.status !== 'starting') {
      changed = (await moveStep(doc, step, inline)) || changed
    } else if (
      step.method &&
      !step.ceilingWait &&
      (step.status === 'running' || step.status === 'waiting')
    ) {
      if (step.methodWait) changed = (await stopHeldMethod(doc, step)) || changed
      else
        changed = (await holdMethod(doc, step, await checkStepMethod(doc, step), inline)) || changed
    }
  }

  return changed
}

/** Finishes or expires a request when it is due; returns whether it did. */
async function settle(doc: BergaRequestDoc) {
  if (doc.steps.every(isSettled)) {
    await bergaRequests().updateOne(
      {
        _id: doc._id,
        status: 'running',
        pausedAt: { $exists: false },
        ...Object.fromEntries(
          doc.steps.flatMap((step) => [
            [stepField(step.index, 'status'), step.status],
            [stepField(step.index, 'reasonCode'), step.reasonCode ?? null],
          ]),
        ),
      },
      { $set: { status: finalStatus(doc.steps, false), updatedAt: new Date() } },
    )

    return true
  }
  if (doc.expiringAt) return false
  if (Date.now() <= doc.deadlineAt.getTime()) return false
  // A question can sit in the owner's Inbox overnight. Give the answer a fresh execution
  // window. Only check the native request store once the running budget would expire.
  const pending = await agentConversations().findOne(
    {
      userId: doc.userId,
      teamId: doc.teamId,
      sessionId: { $in: doc.steps.filter(isLive).map((step) => step.sessionId) },
      archivedAt: { $exists: false },
      'inputRequests.status': 'open',
    },
    { projection: { _id: 1 } },
  )

  if (pending) {
    await bergaRequests().updateOne(
      { ...activeDispatch(doc), deadlineAt: doc.deadlineAt },
      { $set: { deadlineAt: new Date(Date.now() + LIMITS.deadlineMs), updatedAt: new Date() } },
    )

    return true
  }
  await claimExpiry(doc)

  return true
}

async function claimExpiry(doc: BergaRequestDoc) {
  const claimed = await bergaRequests().findOneAndUpdate(
    {
      ...activeDispatch(doc),
      deadlineAt: doc.deadlineAt,
      expiringAt: doc.expiringAt ?? { $exists: false },
    },
    { $set: { expiringAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (claimed) await expire(claimed)
}

/** What the recovery pass moves. A pause holds the next attempt, never the checks or the limits of the one under way. */
export const ADVANCING = {
  status: 'running' as const,
  $or: [
    { pausedAt: { $exists: false } },
    { 'steps.repeat.phase': { $exists: true } },
    {
      steps: {
        $elemMatch: {
          method: { $exists: true },
          $or: [
            { status: 'running' },
            { status: 'waiting', prepared: true, methodWait: { $exists: false } },
            { status: 'waiting', 'methodWait.stopPending': true },
          ],
        },
      },
    },
  ],
}

/**
 * Brings a request up to date: skips steps whose inputs failed, starts the ones
 * now free, reads progress, and finishes it. Safe to run from anywhere, any number of times.
 */
export async function advance(id: string, opts: { inline?: boolean } = {}) {
  for (let pass = 0; pass <= LIMITS.steps * 2 + 2; pass++) {
    const doc = await bergaRequests().findOne({ _id: id })

    if (!doc) return
    if (doc.status !== 'running') return deliverResult(doc, opts)
    if (doc.pausedAt) {
      if (await checkPausedSteps(doc, opts.inline)) continue

      return parkPaused(doc)
    }
    if (await settle(doc)) continue
    if (doc.expiringAt) {
      if (Date.now() - doc.expiringAt.getTime() < LIMITS.startLeaseMs) return
      await claimExpiry(doc)
      continue
    }
    let changed = false

    for (const step of doc.steps) changed = (await moveStep(doc, step, opts.inline)) || changed
    if (!changed) return
  }
}
