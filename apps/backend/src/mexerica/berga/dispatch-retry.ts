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
import { checkStepMethod } from './dispatch-method'
import { activeDispatch, bergaRequests } from './dispatch-store'
import { assertLaunchReviewer } from './reviewer-dispatch'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'

import { getConversationBySessionId } from '@/lib/agent/db'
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
    await assertLaunchReviewer(doc, step, bot, step.route)
    if (step.projectDeadline) await activeDeadline(doc, step)
    const marks = await requestMarks(doc)

    if (step.reviewStamp) {
      const { assertReviewed } = await import('./dispatch-review')
      const current = await eligibleBot(scopeOf(doc), step.botId, doc.originSessionId)
      const method = await checkStepMethod(doc, step)

      if (method.problem) throw refuseStep('Review the method before retrying.')
      const route = await bergaDispatchDeps.forecastRoute(scopeOf(doc), current, step, doc.locale)

      await assertReviewed(doc, step, current, step.route)
      await assertReviewed(
        doc,
        { ...step, methodPin: method.pin ?? step.methodPin },
        current,
        route,
      )
      const task = await getConversationBySessionId(step.sessionId)

      if (
        !task ||
        task.archivedAt ||
        task.parentSessionId !== step.botId ||
        task.teamId !== doc.teamId ||
        task.userId !== doc.userId ||
        task.runtimeId !== (route?.runtimeId ?? current.runtimeId)
      )
        throw refuseStep('Review the current computer before retrying.')
    }
    await bergaDispatchDeps.startTurn({
      ...botActor(doc, step.botId),
      targetSessionId: step.sessionId,
      messageId: retryId,
      prompt: retryBrief(step),
      ...marks,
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
