// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { retryBrief } from './dispatch-brief'
import { holdAtCeiling } from './dispatch-ceiling'
import { setStep, wasStopped } from './dispatch-claims'
import { activeDeadline } from './dispatch-deadline'
import {
  bergaDispatchDeps,
  botActor,
  eligibleBot,
  reasonOf,
  refuseStep,
  requestMarks,
  scopeOf,
  stepField,
  stopTask,
} from './dispatch-deps'
import { activeDispatch, bergaRequests } from './dispatch-store'
import { assertLaunchReviewer } from './reviewer-dispatch'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

/** The one automatic retry of a stalled step: the same Task is asked again, never a new Task. */
export async function retryStep(doc: BergaRequestDoc, step: StoredStep) {
  const at = new Date()
  const retryId = `delegation-${step.sessionId}-retry-${randomUUID()}`
  // Only the worker that records the retry sends it, so a step is asked again once.
  const claimed = await bergaRequests().updateOne(
    {
      ...activeDispatch(doc),
      [stepField(step.index, 'status')]: 'running',
      [stepField(step.index, 'retriedAt')]: { $exists: false },
    },
    {
      $set: {
        [stepField(step.index, 'retriedAt')]: at,
        [stepField(step.index, 'retryId')]: retryId,
        updatedAt: at,
      },
      $unset: {
        [stepField(step.index, 'retryRespondedAt')]: '',
        ...(step.requiredReviewer ? { [stepField(step.index, 'confirmedReviewer')]: '' } : {}),
      },
    },
  )

  if (!claimed.modifiedCount) return false
  try {
    // The Bot may have been archived, shared out or marked since the step began.
    if (!(await getTeamMembership(doc.userId, doc.teamId)))
      throw refuseStep('You no longer belong to this team.')
    const bot = await eligibleBot(scopeOf(doc), step.botId, doc.originSessionId)

    if (step.ceilingOverride !== 'retry')
      await bergaDispatchDeps.checkCeiling(scopeOf(doc), bot, step.sessionId, {
        locale: doc.locale,
      })
    if (step.reviewStamp) {
      const { assertReviewed } = await import('./dispatch-review')

      await assertReviewed(doc, step, bot, step.route)
    }
    await assertLaunchReviewer(doc, step, bot, step.route)
    if (step.projectDeadline) await activeDeadline(doc, step)
    await bergaDispatchDeps.startTurn({
      ...botActor(doc, step.botId),
      targetSessionId: step.sessionId,
      messageId: retryId,
      prompt: retryBrief(step),
      ...(await requestMarks(doc)),
    })
    const now = await bergaRequests().findOne(
      { _id: doc._id },
      { projection: { status: 1, steps: 1 } },
    )

    // A stop that landed while the retry was starting must still reach its Task.
    if (wasStopped(now, step)) await stopTask(doc, step)
  } catch (error) {
    if (await holdAtCeiling(doc, step, error)) return true
    await setStep(doc, step, ['running'], { status: 'failed', reason: reasonOf(error) })
    logError('berga.dispatch.step_retry_failed', error, { request_id: doc._id, step: step.index })
  }

  return true
}
