import { logError } from '@/lib/observability'

import { cancelConsultations } from './consultation-queue'
import { bergaDispatchDeps, botActor, reasonOf, stepField } from './dispatch-deps'
import {
  bergaRequests,
  clip,
  isAwaitingOutcome,
  isLive,
  isTerminal,
  LIMITS,
} from './dispatch-store'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'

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
  if (!step.prepared && step.route)
    await bergaDispatchDeps.releaseRoute(scope, step.botId, step.key).catch((error: unknown) => {
      logError('berga.dispatch.route_release_failed', error, { request_id: doc._id })
    })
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
