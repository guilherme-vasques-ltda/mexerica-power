import { getConversationBySessionId } from '@/lib/agent/db'
import { canReply, conversationAccess, generalAccessOf, isBot } from '@/lib/agent/db/access'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { delegationThreadId } from '@/lib/agent/delegation-thread-id'
import { AppError } from '@/lib/errors'
import { reservedRootOf } from '@/mexerica/reserved-bots/boundary'

import { liveOrigin } from './dispatch-deliver'
import { botActor, eligibleBot, scopeOf } from './dispatch-deps'
import { isBusy } from './dispatch-idle'
import { bergaRequests } from './dispatch-store'
import { adjustmentCandidate } from './step-adjustment-candidate'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'

type StepTarget = { index: number; sessionId: string }

async function privateRequest(scope: BergaScope, id: string) {
  const request = await bergaRequests().findOne({
    _id: id,
    ...scope,
    originChannelId: { $exists: false },
  })

  if (!request || !(await liveOrigin(request)))
    throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')

  return request
}

/** Resolve the original Task, checking the delegation key and current permissions together. */
async function adjustmentTarget(doc: BergaRequestDoc, step: StoredStep | undefined) {
  if (!adjustmentCandidate(doc, step) || doc.steps[step.index] !== step) return null
  const id = delegationThreadId(botActor(doc, step.botId), step.key)

  if (id !== step.sessionId) return null
  const task = await getConversationBySessionId(id)

  if (
    !task ||
    task.userId !== doc.userId ||
    task.teamId !== doc.teamId ||
    task.parentSessionId !== step.botId ||
    task.delegation?.requestId !== step.key ||
    !task.delegation.ready ||
    task.kind === 'channel' ||
    isBot(task) ||
    task.botTopicOf ||
    task.originChannelIds?.length ||
    task.participantIds?.length ||
    generalAccessOf(task) !== 'none' ||
    task.archivedAt ||
    !canReply(conversationAccess(task, doc.userId)) ||
    openInputRequests(task).length ||
    task.waitingAnswers?.length
  )
    return null

  try {
    await eligibleBot(scopeOf(doc), step.botId, doc.originSessionId)
  } catch (error) {
    if (error instanceof AppError && error.code === 'berga_step_refused') return null
    throw error
  }
  if ((await reservedRootOf(id)) || (await isBusy(doc, step))) return null

  return { index: step.index, sessionId: id }
}

/** The live affordances for one selected request, with no conversations discovered by name. */
export async function readStepAdjustments(scope: BergaScope, id: string) {
  const doc = await privateRequest(scope, id)
  const targets = await Promise.all(doc.steps.map((step) => adjustmentTarget(doc, step)))

  return { steps: targets.filter((target) => target !== null) }
}

/** Recheck a clicked affordance. This read does not start a turn or update a report. */
export async function confirmStepAdjustment(scope: BergaScope, id: string, expected: StepTarget) {
  const doc = await privateRequest(scope, id)
  const step = doc.steps[expected.index]
  const target = step?.sessionId === expected.sessionId && (await adjustmentTarget(doc, step))

  if (target && step) {
    // Reports or a membership change can land while the conversation and queue are checked.
    const latest = await privateRequest(scope, id)
    const current = latest.steps[expected.index]

    if (
      adjustmentCandidate(latest, current) &&
      latest.originSessionId === doc.originSessionId &&
      current.index === expected.index &&
      current.key === step.key &&
      current.botId === step.botId &&
      current.sessionId === expected.sessionId
    )
      return target
  }
  throw new AppError(
    409,
    'berga_adjustment_unavailable',
    'This step is no longer available for an adjustment.',
  )
}
