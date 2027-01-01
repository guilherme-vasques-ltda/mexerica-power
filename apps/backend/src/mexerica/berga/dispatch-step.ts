import { stepBrief } from './dispatch-brief'
import { holdAtCeiling } from './dispatch-ceiling'
import { claimStep, setStep, wasStopped } from './dispatch-claims'
import { activeDeadline } from './dispatch-deadline'
import {
  bergaDispatchDeps,
  botActor,
  eligibleBot,
  reasonOf,
  refuseStep,
  requestMarks,
  scopeOf,
  stopTask,
} from './dispatch-deps'
import { hasStopped } from './dispatch-idle'
import { checkStepMethod, holdMethod, launchMessage } from './dispatch-method'
import { ingestReport } from './dispatch-report'
import { retryStep } from './dispatch-retry'
import { bergaRequests, dependenciesOf } from './dispatch-store'
import { assertLaunchReviewer } from './reviewer-dispatch'
import { crashedStepNext, isCrashed, resumeCrashedStep } from './run-crash'
import { checkRepeat, firstAttempt } from './until/run'

import type { BergaRequestDoc, StoredStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'

import { getConversationBySessionId } from '@/lib/agent/db'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

export { ingestReport }

/** Routes, prepares and starts the step's Task under its Bot; returns whether the Task exists. */
async function launchStep(
  doc: BergaRequestDoc,
  step: StoredStep,
  prepared: { done: boolean },
  inline: boolean,
) {
  const scope = scopeOf(doc)

  if (!(await getTeamMembership(doc.userId, doc.teamId)))
    throw refuseStep('You no longer belong to this team.')
  const bot = await eligibleBot(scope, step.botId, doc.originSessionId)
  const check = await checkStepMethod(doc, step)

  if (check.problem) {
    await holdMethod(doc, { ...step, status: 'starting' }, check, inline)

    return false
  }
  const route = await bergaDispatchDeps.pickRoute(scope, bot, step, {
    key: step.key,
    locale: doc.locale,
    ...(step.ceilingOverride === 'start' ? { overCeiling: true } : {}),
  })

  if (
    step.route &&
    (step.route.runtimeId !== route.runtimeId ||
      step.route.model !== route.model ||
      step.route.effort !== route.effort)
  )
    throw refuseStep(
      'The route changed during recovery. Check the original job before trying again.',
    )
  const methodPin = check.pin ?? step.methodPin
  const pinned = { ...step, methodPin }

  if (step.reviewStamp) {
    const { assertReviewed } = await import('./dispatch-review')

    await assertReviewed(doc, pinned, bot, route)
  }
  let brief = step.brief ?? stepBrief(bot, pinned, dependenciesOf(doc, step))

  if (step.projectDeadline) {
    const field = await activeDeadline(doc, step)

    brief = stepBrief(bot, { ...pinned, prompt: `${step.prompt}\n\n${field.instruction}` }, [])
    if (step.brief && step.brief !== brief) throw refuseStep('The deadline request changed.')
  }

  if (
    !(await setStep(doc, step, ['starting'], {
      route,
      brief,
      ...(check.pin ? { methodPin: check.pin } : {}),
      ...firstAttempt(step),
    }))
  )
    throw refuseStep('The request ended before preparation.')
  const actor = botActor(doc, bot.sessionId)

  await assertLaunchReviewer(doc, step, bot, route)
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
      ...(step.requiredReviewer ? { requiredReviewer: step.requiredReviewer } : {}),
      ...(doc.stopPoints ? { stopPoints: doc.stopPoints } : {}),
    },
  )

  if (threadId !== step.sessionId) throw new Error('The job does not match this step.')
  prepared.done = true
  if (!(await setStep(doc, step, ['starting'], { prepared: true })))
    throw refuseStep('The request ended before launch.')
  const marks = await requestMarks(doc)
  const latest = await checkStepMethod(doc, pinned)

  if (latest.problem) {
    await holdMethod(doc, { ...step, status: 'starting' }, latest, inline)

    return false
  }
  if (step.projectDeadline) await activeDeadline(doc, step)
  if (step.reviewStamp) {
    const { assertReviewed } = await import('./dispatch-review')
    const currentBot = await eligibleBot(scope, step.botId, doc.originSessionId)
    const currentRoute = await bergaDispatchDeps.forecastRoute(scope, currentBot, step, doc.locale)

    await assertReviewed(
      doc,
      { ...pinned, methodPin: latest.pin ?? pinned.methodPin },
      currentBot,
      currentRoute,
    )
  }
  await bergaDispatchDeps.startTurn({
    ...actor,
    targetSessionId: threadId,
    ...(await launchMessage(pinned, messageId, brief)),
    ...marks,
  })

  return true
}

async function reconcileStart(doc: BergaRequestDoc, step: StoredStep) {
  const task = await getConversationBySessionId(step.sessionId)

  if (
    task?.parentSessionId !== step.botId ||
    task.userId !== doc.userId ||
    task.teamId !== doc.teamId ||
    !task.taskReport
  )
    return false

  return ingestReport(doc, step, task.taskReport)
}

export async function startStep(doc: BergaRequestDoc, candidate: StoredStep, inline = false) {
  if (
    candidate.status === 'starting' &&
    candidate.prepared &&
    doc.resumedAt &&
    (!candidate.startingAt || candidate.startingAt <= doc.resumedAt)
  )
    return reconcileStart(doc, candidate)
  const startingAt = await claimStep(doc, candidate)

  if (!startingAt) return false
  const step = { ...candidate, startingAt }
  const prepared = { done: Boolean(step.prepared) }

  try {
    if (!(await launchStep(doc, step, prepared, inline))) return true
    const started = await setStep(doc, step, ['starting'], {
      status: 'running',
      startedAt: new Date(),
    })
    const now = await bergaRequests().findOne(
      { _id: doc._id },
      { projection: { status: 1, steps: 1 } },
    )

    // A stop that landed while this step was starting must still reach its Task.
    if (!started && wasStopped(now, step)) await stopTask(doc, step)
  } catch (error) {
    if (await holdAtCeiling(doc, step, error, inline)) return true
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

/** A crashed step: back to running once its Task runs again; until then it waits as failed. */
async function followCrash(doc: BergaRequestDoc, step: StoredStep, task: AgentConversation) {
  const crashedAt = step.crashedAt?.getTime()

  if (crashedAt === undefined || task.userId !== doc.userId || task.teamId !== doc.teamId)
    return false
  if (task.runtimeOperation && task.runtimeOperation.expiresAt.getTime() > Date.now()) return false
  const local = getLocalActiveAgentRun(doc.userId, step.sessionId)

  if (local && Date.parse(local.startedAt) > crashedAt) return resumeCrashedStep(doc, step)
  const { getActiveAgentRunForSession } = await import('@/lib/agent/run-store')
  const shared = await getActiveAgentRunForSession(doc.userId, step.sessionId)
  const startedAt = Number(shared?.startedAt)
  const active = Number.isSafeInteger(startedAt) && startedAt > crashedAt
  const next = crashedStepNext(step, { active, now: new Date() })

  return next === 'resume' ? resumeCrashedStep(doc, step) : false
}

/** A step whose report never came through the queue: read it, retry it once if it stalled, or fail it with the reason. */
export async function checkProgress(doc: BergaRequestDoc, step: StoredStep, inline = false) {
  if (doc.pausedAt && !step.repeat) return false
  if (step.method) {
    const check = await checkStepMethod(doc, step)

    if (check.problem) return holdMethod(doc, step, check, inline)
  }
  const task = await getConversationBySessionId(step.sessionId)

  if (
    !task ||
    task.archivedAt ||
    task.parentSessionId !== step.botId ||
    task.userId !== doc.userId ||
    task.teamId !== doc.teamId
  )
    return setStep(doc, step, [step.status], {
      status: 'failed',
      reason: 'The job was archived or moved before it reported.',
    })
  if (isCrashed(step)) return followCrash(doc, step, task)
  if (step.repeat) return checkRepeat(doc, step, task)
  const report = task.taskReport
  const beforeMethodResume = report && step.methodResumeAt && report.at < step.methodResumeAt

  if (report && report.id !== step.reportId && !beforeMethodResume)
    return ingestReport(doc, step, report)
  if (step.status !== 'running' || !(await hasStopped(doc, step, task))) return false
  if (!step.retriedAt) return retryStep(doc, step)

  return setStep(doc, step, ['running'], {
    status: 'failed',
    reason: 'The job stopped twice without reporting a result, even after one automatic retry.',
    reasonCode: 'stalled_after_retry',
  })
}
