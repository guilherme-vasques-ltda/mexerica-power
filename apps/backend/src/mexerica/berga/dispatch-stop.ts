import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { cancelConsultations } from './consultation-queue'
import { setStep } from './dispatch-claims'
import { bergaDispatchDeps, botActor, reasonOf, stepField, stopTask } from './dispatch-deps'
import { assertMember } from './dispatch-reads'
import { advance } from './dispatch-run'
import {
  bergaRequests,
  canStopStep,
  clip,
  isAwaitingOutcome,
  isLive,
  isTerminal,
  LIMITS,
  requestView,
} from './dispatch-store'
import { endRepeat } from './until/state'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'

async function releaseRoute(doc: BergaRequestDoc, scope: BergaScope, step: StoredStep) {
  if (!step.route) return
  await bergaDispatchDeps.releaseRoute(scope, step.botId, step.key).catch((error: unknown) => {
    logError('berga.dispatch.route_release_failed', error, { request_id: doc._id })
  })
}

/** Asks one step's Task to stop, then records it as stopped with what is known of the stop. */
async function stopStep(doc: BergaRequestDoc, scope: BergaScope, step: StoredStep) {
  let reason = step.prepared ? 'Stopped on request.' : 'Stopped before it started.'

  if (step.prepared && (isLive(step) || isAwaitingOutcome(step))) {
    try {
      await bergaDispatchDeps.stopThread(botActor(doc, step.botId), step.sessionId)
    } catch (error) {
      reason = clip(`Stop requested, but not confirmed: ${reasonOf(error)}`, LIMITS.reason)
    }
  }
  await bergaRequests().updateOne(
    { _id: doc._id, [stepField(step.index, 'status')]: step.status },
    {
      $set: {
        [stepField(step.index, 'status')]: 'stopped',
        [stepField(step.index, 'reason')]: reason,
        [stepField(step.index, 'finishedAt')]: new Date(),
        updatedAt: new Date(),
      },
      ...(isAwaitingOutcome(step) ? { $unset: { [stepField(step.index, 'reasonCode')]: '' } } : {}),
    },
  )
  if (!step.prepared) await releaseRoute(doc, scope, step)
}

/** Marks a running request stopped, then stops each of its steps that is not final yet. */
export async function stopRequest(doc: BergaRequestDoc, scope: BergaScope) {
  if (doc.status === 'running') {
    const at = new Date()

    await bergaRequests().updateOne(
      { _id: doc._id, status: 'running' },
      { $set: { status: 'stopped', stopRequestedAt: at, updatedAt: at, 'delivery.droppedAt': at } },
    )
  }
  const stopped = await bergaRequests().findOne({ _id: doc._id })

  if (stopped?.status !== 'stopped') return
  await cancelConsultations(stopped)
  for (const step of stopped.steps)
    if (!isTerminal(step.status) || isAwaitingOutcome(step)) await stopStep(stopped, scope, step)
}

const TRIES = 3

/** Closes one step first, so nothing starts it again, then asks its Task to stop. */
async function closeStep(doc: BergaRequestDoc, scope: BergaScope, step: StoredStep) {
  const reason = step.prepared ? 'Stopped on request.' : 'Stopped before it started.'
  const closed = step.repeat
    ? await endRepeat(doc, step, 'cancelled')
    : await setStep(doc, step, [step.status], { status: 'stopped', reason })

  if (!closed) return false
  await cancelConsultations({ ...doc, steps: [step] })
  if (!step.prepared) {
    await releaseRoute(doc, scope, step)

    return true
  }
  const unconfirmed = await stopTask(doc, step)

  if (unconfirmed)
    await bergaRequests().updateOne(
      { _id: doc._id, [stepField(step.index, 'status')]: 'stopped' },
      { $set: { [stepField(step.index, 'reason')]: clip(unconfirmed, LIMITS.reason) } },
    )

  return true
}

/** Stops one step and lets the rest of the request go on; what depends on it is skipped. */
export async function stopBergaStep(scope: BergaScope, requestId: string, index: number) {
  await assertMember(scope)
  const read = () => bergaRequests().findOne({ _id: requestId, ...scope })

  for (let attempt = 0; attempt < TRIES; attempt++) {
    const doc = await read()
    const step = doc?.steps[index]

    if (!doc || !step) throw new AppError(404, 'berga_step_not_found', 'No such Berga step.')
    // Already over, or stopped by someone else: the answer says how it stands.
    if (!canStopStep(doc, step)) return requestView(doc)
    // Read again when another worker moved the step meanwhile.
    if (!(await closeStep(doc, scope, step))) continue
    await advance(requestId)
    const after = await read()

    return requestView(after ?? doc)
  }
  throw new AppError(409, 'berga_step_changed', 'The step changed. Try again.')
}
