import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { methodExplanation } from '../bot-packages/required-method'

import { retryBrief } from './dispatch-brief'
import { deliverMethodWait, liveOrigin } from './dispatch-deliver'
import { bergaDispatchDeps, eligibleBot, scopeOf, stepField, stopTask } from './dispatch-deps'
import { activeDispatch, bergaRequests, LIMITS, requestView } from './dispatch-store'

import type { MethodCheck, MethodProblem } from '../bot-packages/required-method'
import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { ThreadActor } from '@/lib/agent/thread-bridge'

export type MethodWait = {
  receipt: string
  problem: MethodProblem
  stopPending?: true
  stopClaimedAt?: Date
}

export const methodWait = (problem: MethodProblem, stopPending = false): MethodWait => ({
  receipt: randomUUID(),
  problem,
  ...(stopPending ? { stopPending: true as const } : {}),
})

export function checkStepMethod(
  doc: Pick<BergaRequestDoc, 'teamId' | 'userId'>,
  step: Pick<StoredStep, 'method' | 'methodPin' | 'botId'>,
): Promise<MethodCheck> {
  return step.method
    ? bergaDispatchDeps.checkMethod(
        { ...scopeOf(doc), botId: step.botId },
        step.method,
        step.methodPin,
      )
    : Promise.resolve({})
}

/** A resumed step is a new message. A restart can lose `startedAt` after the Task got the request. */
export async function launchMessage(step: StoredStep, messageId: string, brief: string) {
  if (!step.methodResumeAt) return { messageId, prompt: brief }
  const asked = step.startedAt || (await getConversationBySessionId(step.sessionId))?.messageCount

  return {
    messageId: `${messageId}-method-${step.methodResumeAt.getTime()}`,
    prompt: asked ? retryBrief(step, true) : brief,
  }
}

export function prepareMethodChecks(
  scope: Pick<BergaRequestDoc, 'teamId' | 'userId'>,
  steps: Pick<StoredStep, 'method' | 'botId'>[],
) {
  if (!config.mexericaBergaRequiredMethod && steps.some((step) => step.method))
    throw new AppError(
      409,
      'berga_method_disabled',
      'Required methods are unavailable on this server.',
    )

  return Promise.all(steps.map((step) => checkStepMethod(scope, step)))
}

export function logMethodWait(wait: MethodWait, phase: string) {
  logEvent('info', 'berga.dispatch.method_held', { kind: wait.problem.kind, phase })
}

/** Reject reports from before the latest method resume, even if the reader saw an older step. */
export function methodReportFilter(step: StoredStep, at: Date) {
  return {
    [stepField(step.index, 'methodWait')]: { $exists: false },
    [stepField(step.index, 'methodResumeAt')]: { $not: { $gt: at } },
  }
}

/** Holds only this step. On a running task, stop it before allowing any resume. */
export async function holdMethod(
  doc: BergaRequestDoc,
  step: StoredStep,
  check: MethodCheck,
  inline = false,
) {
  if (!step.method || !check.problem) return false
  const field = (name: string) => stepField(step.index, name)
  const stop = Boolean(step.prepared)
  const wait = methodWait(check.problem, stop)

  const changed = await bergaRequests().updateOne(
    {
      _id: doc._id,
      status: 'running',
      expiringAt: { $exists: false },
      [field('status')]: step.status,
      [field('methodWait')]: { $exists: false },
      [field('methodResumeAt')]: step.methodResumeAt ?? { $exists: false },
      ...(step.status === 'starting' ? { [field('startingAt')]: step.startingAt } : {}),
    },
    {
      $set: {
        [field('status')]: 'waiting',
        [field('methodWait')]: wait,
        ...(check.pin ? { [field('methodPin')]: check.pin } : {}),
        updatedAt: new Date(),
      },
    },
  )

  if (!changed.modifiedCount) return false
  const held = { ...step, methodWait: wait }

  logMethodWait(wait, step.status)
  if (wait.stopPending) await stopHeldMethod(doc, held)
  // The active tool call includes the waiting reason in its reply.
  if (!inline)
    await deliverMethodWait(doc, held).catch((error: unknown) => {
      logError('berga.dispatch.method_notice_failed', error, { request_id: doc._id })
    })

  return true
}

export async function stopHeldMethod(doc: BergaRequestDoc, step: StoredStep) {
  const wait = step.methodWait

  if (!wait?.stopPending) return false
  const field = (name: string) => stepField(step.index, name)
  const claimedAt = new Date()
  const claim = field('methodWait.stopClaimedAt')
  const owned = {
    _id: doc._id,
    status: 'running' as const,
    [field('status')]: 'waiting',
    [field('methodWait.receipt')]: wait.receipt,
    [field('methodWait.stopPending')]: true,
  }
  const acquired = await bergaRequests().updateOne(
    {
      ...owned,
      $or: [
        { [claim]: { $exists: false } },
        { [claim]: { $lt: new Date(claimedAt.getTime() - LIMITS.startLeaseMs) } },
      ],
    },
    { $set: { [claim]: claimedAt } },
  )

  if (!acquired.modifiedCount || (await stopTask(doc, step))) return false
  const result = await bergaRequests().updateOne(
    { ...owned, [claim]: claimedAt },
    {
      $unset: { [field('methodWait.stopPending')]: '', [claim]: '' },
      $set: { updatedAt: new Date() },
    },
  )

  return result.modifiedCount > 0
}

/** The caller is the owner in the original private conversation. The receipt guards concurrent replies. */
export async function recheckMethod(
  actor: ThreadActor,
  input: { requestId: string; step: number; receipt: string; acceptRevision?: number },
) {
  const doc = await bergaRequests().findOne({
    _id: input.requestId,
    teamId: actor.teamId,
    userId: actor.userId,
    originSessionId: actor.sessionId,
  })

  if (!doc || !(await liveOrigin(doc)))
    throw new AppError(
      404,
      'berga_request_not_found',
      'No such Berga request in this conversation.',
    )
  const step = doc.steps[input.step]
  const wait = step?.methodWait

  if (
    !step?.method ||
    !wait ||
    wait.receipt !== input.receipt ||
    doc.status !== 'running' ||
    doc.pausedAt ||
    doc.expiringAt ||
    doc.deadlineAt.getTime() <= Date.now()
  )
    return requestView(doc, 'model')
  if (wait.stopPending && !(await stopHeldMethod(doc, step))) return requestView(doc, 'model')
  await eligibleBot(scopeOf(doc), step.botId, doc.originSessionId)
  const approved =
    wait.problem.kind === 'method_changed' && wait.problem.current.revision === input.acceptRevision
      ? { ...wait.problem.current, accounts: step.methodPin?.accounts }
      : undefined
  const check = await checkStepMethod(doc, approved ? { ...step, methodPin: approved } : step)
  const field = (name: string) => stepField(step.index, name)
  const at = new Date()
  const where = {
    ...activeDispatch(doc),
    deadlineAt: { $gt: at },
    [field('status')]: 'waiting',
    [field('methodWait.receipt')]: wait.receipt,
  }
  const pin = check.pin ?? approved

  if (check.problem) {
    const changed = JSON.stringify(check.problem) !== JSON.stringify(wait.problem)

    if (changed || approved)
      await bergaRequests().updateOne(where, {
        $set: {
          [field('methodWait')]: methodWait(check.problem),
          ...(pin ? { [field('methodPin')]: pin } : {}),
          updatedAt: at,
        },
      })
  } else {
    // The attempt already ended. Resume checking its result without asking the Task to run again.
    const status = step.repeat?.phase === 'verifying' ? 'running' : 'pending'
    const resumed = await bergaRequests().updateOne(where, {
      $set: {
        [field('status')]: status,
        ...(pin ? { [field('methodPin')]: pin } : {}),
        [field('methodResumeAt')]: at,
        updatedAt: at,
      },
      $unset: { [field('methodWait')]: '', [field('reason')]: '', [field('retriedAt')]: '' },
    })

    if (resumed.modifiedCount) {
      const { advance } = await import('./dispatch-run')

      await advance(doc._id, { inline: true })
    }
  }

  const current = await bergaRequests().findOne({ _id: doc._id })

  return requestView(current ?? doc, 'model')
}

/** Scope to a real delegated Task and verify again immediately before handing out the Skill. */
export async function requiredMethodRead(
  input: {
    teamId: string
    userId: string
    sessionId: string
    botId: string
    key: string
  },
  requested: { revision: number; packageVersion: string },
) {
  const doc = await bergaRequests().findOne({
    userId: input.userId,
    teamId: input.teamId,
    steps: { $elemMatch: { sessionId: input.sessionId, key: input.key, botId: input.botId } },
  })
  const step = doc?.steps.find((item) => item.sessionId === input.sessionId)

  if (!doc || !step?.method) return
  if (step.methodWait) return methodExplanation(step.method, step.methodWait.problem)
  if (doc.status !== 'running' || !['starting', 'running', 'waiting'].includes(step.status))
    return 'This step has ended. Ask Berga before continuing it.'
  const check = await checkStepMethod(doc, step)

  if (check.problem) {
    if (step.status !== 'starting') await holdMethod(doc, step, check)

    return methodExplanation(step.method, check.problem)
  }
  if (
    check.pin?.revision !== requested.revision ||
    check.pin.packageVersion !== requested.packageVersion
  )
    return 'The package changed while it was being read. Read the required Skill again.'
}
