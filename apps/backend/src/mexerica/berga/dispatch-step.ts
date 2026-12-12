import { getConversationBySessionId } from '@/lib/agent/db'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { stepBrief } from './dispatch-brief'
import {
  bergaDispatchDeps,
  botActor,
  eligibleBot,
  reasonOf,
  refuseStep,
  scopeOf,
  stepField,
  stopTask,
} from './dispatch-deps'
import { bergaRequests, clip, isTerminal, LIMITS } from './dispatch-store'

import type { BergaRequestDoc, BergaStepStatus, StoredStep } from './dispatch-store'

/** Moves one step on only from the state it was read in, so racing workers change it once. */
export async function setStep(
  doc: BergaRequestDoc,
  step: StoredStep,
  from: BergaStepStatus[],
  change: Partial<StoredStep>,
) {
  const at = new Date()
  const set = Object.fromEntries(
    Object.entries({
      ...change,
      ...(change.status && isTerminal(change.status) ? { finishedAt: at } : {}),
    }).map(([field, value]) => [stepField(step.index, field), value]),
  )
  const result = await bergaRequests().updateOne(
    { _id: doc._id, status: 'running', [stepField(step.index, 'status')]: { $in: from } },
    { $set: { ...set, updatedAt: at } },
  )

  return result.matchedCount > 0
}

/** The steps a step waits on, as stored in the same request. */
export const dependenciesOf = (doc: BergaRequestDoc, step: StoredStep) =>
  step.dependsOn.flatMap((index) => doc.steps[index] ?? [])

/** Takes a pending step, or one whose start was interrupted, for this worker alone. */
async function claimStep(doc: BergaRequestDoc, step: StoredStep) {
  const status = stepField(step.index, 'status')
  const startingAt = stepField(step.index, 'startingAt')
  const claimable =
    step.status === 'starting'
      ? { [status]: 'starting', [startingAt]: { $lt: new Date(Date.now() - LIMITS.startLeaseMs) } }
      : { [status]: 'pending' }
  const claimed = await bergaRequests().updateOne(
    { _id: doc._id, status: 'running', ...claimable },
    { $set: { [status]: 'starting', [startingAt]: new Date(), updatedAt: new Date() } },
  )

  return claimed.modifiedCount > 0
}

/** Routes, prepares and starts the step's Task under its Bot; returns whether the Task exists. */
async function launchStep(doc: BergaRequestDoc, step: StoredStep, prepared: { done: boolean }) {
  const scope = scopeOf(doc)

  if (!(await getTeamMembership(doc.userId, doc.teamId)))
    throw refuseStep('You no longer belong to this team.')
  const bot = await eligibleBot(scope, step.botId, doc.originSessionId)
  const route = await bergaDispatchDeps.pickRoute(scope, bot, step, {
    key: step.key,
    locale: doc.locale,
  })

  if (
    step.route &&
    (step.route.runtimeId !== route.runtimeId ||
      step.route.model !== route.model ||
      step.route.effort !== route.effort)
  )
    throw refuseStep(
      'The route changed during recovery. Check the original Task before trying again.',
    )
  const brief = step.brief ?? stepBrief(bot, step, dependenciesOf(doc, step))

  if (!(await setStep(doc, step, ['starting'], { route, brief })))
    throw refuseStep('The request ended before preparation.')
  const actor = botActor(doc, bot.sessionId)
  // Under the specialist, so its Bot is the Task's credential source and permission mode.
  const { threadId, messageId } = await bergaDispatchDeps.prepareThread(
    actor,
    bot,
    brief,
    step.title,
    {
      ...(route.runtimeId ? { runtimeId: route.runtimeId } : {}),
      ...(route.model ? { model: route.model } : {}),
      ...(route.effort ? { effort: route.effort } : {}),
      requestId: step.key,
    },
  )

  if (threadId !== step.sessionId) throw new Error('The Task does not match this step.')
  prepared.done = true
  if (!(await setStep(doc, step, ['starting'], { prepared: true })))
    throw refuseStep('The request ended before launch.')
  await bergaDispatchDeps.startTurn({
    ...actor,
    targetSessionId: threadId,
    messageId,
    prompt: brief,
  })
}

export async function startStep(doc: BergaRequestDoc, step: StoredStep) {
  if (!(await claimStep(doc, step))) return false
  const prepared = { done: Boolean(step.prepared) }

  try {
    await launchStep(doc, step, prepared)
    const started = await setStep(doc, step, ['starting'], {
      status: 'running',
      startedAt: new Date(),
    })
    const now = await bergaRequests().findOne({ _id: doc._id }, { projection: { status: 1 } })

    // A stop that landed while this step was starting must still reach its Task.
    if (!started && now?.status === 'stopped') await stopTask(doc, step)
  } catch (error) {
    await setStep(doc, step, ['starting'], { status: 'failed', reason: reasonOf(error) })
    if (!prepared.done || !(await taskStarted(step)))
      await bergaDispatchDeps
        .releaseRoute(scopeOf(doc), step.botId, step.key)
        .catch((cause: unknown) => {
          logError('berga.dispatch.route_release_failed', cause, { request_id: doc._id })
        })
    logError('berga.dispatch.step_start_failed', error, { request_id: doc._id, step: step.index })
  }

  return true
}

async function taskStarted(step: StoredStep) {
  const task = await getConversationBySessionId(step.sessionId)

  return Boolean(task?.messageCount)
}

type Report = { id: string; status: BergaStepStatus; summary: string; at: Date }

/** A report changes its step once, and an older one never replaces a newer one. */
export async function ingestReport(doc: BergaRequestDoc, step: StoredStep, report: Report) {
  const field = (name: string) => stepField(step.index, name)
  const at = new Date()
  const result = await bergaRequests().updateOne(
    {
      _id: doc._id,
      [field('sessionId')]: step.sessionId,
      [field('status')]: { $nin: ['pending', 'stopped', 'skipped'] },
      [field('reportId')]: { $ne: report.id },
      $or: [
        { [field('reportedAt')]: { $exists: false } },
        { [field('reportedAt')]: { $lte: report.at } },
      ],
    },
    {
      $set: {
        [field('status')]: report.status,
        [field('summary')]: clip(report.summary, LIMITS.summary),
        [field('reportId')]: report.id,
        [field('reportedAt')]: report.at,
        ...(isTerminal(report.status) ? { [field('finishedAt')]: at } : {}),
        updatedAt: at,
      },
      $unset: { [field('reason')]: '' },
    },
  )

  return result.modifiedCount > 0
}

/** A step whose report never came through the queue: read it, or say plainly that none came. */
export async function checkProgress(doc: BergaRequestDoc, step: StoredStep) {
  const task = await getConversationBySessionId(step.sessionId)

  if (!task || task.archivedAt || task.parentSessionId !== step.botId)
    return setStep(doc, step, [step.status], {
      status: 'failed',
      reason: 'The Task was archived or moved before it reported.',
    })
  const report = task.taskReport

  if (report && report.id !== step.reportId)
    return ingestReport(doc, step, { ...report, status: report.status })
  const since = Math.max(task.lastActiveAt.getTime(), step.startedAt?.getTime() ?? 0)

  if (step.status !== 'running' || Date.now() - since < LIMITS.idleMs) return false
  const { openInputRequests } = await import('@/lib/agent/db/pending-decision')

  if (openInputRequests(task).length) return false
  const { getActiveAgentRunForSession } = await import('@/lib/agent/run-store')

  if (await getActiveAgentRunForSession(doc.userId, step.sessionId)) return false

  return setStep(doc, step, ['running'], {
    status: 'failed',
    reason: 'The Task stopped without reporting a result.',
  })
}
