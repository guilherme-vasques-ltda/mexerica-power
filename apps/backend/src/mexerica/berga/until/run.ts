// Moves a repeating step: reads the checks after each attempt, then finishes,
// asks the same Task again or stops at a limit. It runs from the request's own
// recovery pass; there is no scheduler here.
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'

import { attemptBrief } from '../dispatch-brief'
import {
  bergaDispatchDeps,
  botActor,
  eligibleBot,
  reasonOf,
  refuseStep,
  scopeOf,
  stopTask,
  voiceStepMayStart,
} from '../dispatch-deps'
import { hasStopped, isBusy, taskThreads } from '../dispatch-idle'
import { ingestReport } from '../dispatch-report'
import { bergaRequests, isLive, LIMITS } from '../dispatch-store'

import { mayRead, readChecks } from './checks'
import { estimatedCost, usageSince } from './spend'
import { attemptField, endRepeat, moveRepeat } from './state'
import { UNTIL_LIMITS } from './types'

import type { BergaRequestDoc, StoredStep } from '../dispatch-store'
import type { BergaUntil, StoredRepeat } from './types'
import type { AgentConversation } from '@/lib/agent/db'

/** The outside readings, as one seam the tests replace. */
export const untilDeps = { mayRead, readChecks, estimatedCost, usageSince }

type Repeating = StoredStep & { until: BergaUntil; repeat: StoredRepeat }

const isRepeating = (step: StoredStep): step is Repeating =>
  Boolean(step.until && step.repeat?.attempts.length)

const since = (at: Date | undefined) => Date.now() - (at?.getTime() ?? 0)

/** Recorded with the brief, before anything runs, so the clock and the count never start late. */
export function firstAttempt(step: StoredStep): { repeat?: StoredRepeat } {
  if (!step.until || !step.repeat || step.repeat.attempts.length) return {}
  const now = Date.now()

  return {
    repeat: {
      ...step.repeat,
      attempts: [{ startedAt: new Date(now) }],
      deadlineAt: new Date(now + step.until.maxMinutes * 60_000),
    },
  }
}

async function measure(doc: BergaRequestDoc, step: Repeating) {
  const { attempts } = step.repeat
  const cost = await untilDeps.estimatedCost(doc.userId, await taskThreads(doc, step))
  const before = attempts.slice(0, -1).reduce((sum, attempt) => sum + (attempt.costUsd ?? 0), 0)
  const complete =
    cost.complete &&
    (await untilDeps.usageSince(doc.userId, step.sessionId, attempts.at(-1)!.startedAt))

  return {
    over: cost.knownUsd >= step.until.maxCostUsd,
    complete,
    fields: complete
      ? { [attemptField(step, 'costUsd')]: Math.max(0, cost.knownUsd - before) }
      : {},
  }
}

const attemptKey = (step: Repeating) => `${step.key}:${String(step.repeat.attempts.length)}`

async function startAttempt(doc: BergaRequestDoc, step: Repeating, failed: string[]) {
  const number = step.repeat.attempts.length

  if (!(await getTeamMembership(doc.userId, doc.teamId)))
    throw refuseStep('You no longer belong to this team.')
  const bot = await eligibleBot(scopeOf(doc), step.botId, doc.originSessionId)

  await voiceStepMayStart(doc, step.botId)
  // Counts against the Bot's monthly limits like any other run, on the machine the Task is on.
  const route = await bergaDispatchDeps.pickRoute(
    scopeOf(doc),
    bot,
    { ...step, ...step.route },
    { key: attemptKey(step), locale: doc.locale },
  )

  if (route.runtimeId !== step.route?.runtimeId)
    throw refuseStep('The computer of this Task may not be used now.')
  await bergaDispatchDeps.startTurn({
    ...botActor(doc, step.botId),
    targetSessionId: step.sessionId,
    messageId: `delegation-${step.sessionId}-attempt-${String(number)}`,
    prompt: attemptBrief(step, { number, max: step.until.maxAttempts, failed }),
  })
}

/** Sends the recorded attempt. Its id is fixed, so a second sending of the same one is ignored. */
async function sendAttempt(doc: BergaRequestDoc, step: Repeating, failed: string[]) {
  try {
    await startAttempt(doc, step, failed)
  } catch (error) {
    await bergaDispatchDeps
      .releaseRoute(scopeOf(doc), step.botId, attemptKey(step))
      .catch((cause: unknown) => {
        logError('berga.dispatch.route_release_failed', cause, { request_id: doc._id })
      })
    await moveRepeat(doc, step, {
      set: { status: 'failed', reason: reasonOf(error), finishedAt: new Date() },
    })
    logError('berga.dispatch.attempt_failed', error, { request_id: doc._id, step: step.index })

    return
  }
  await moveRepeat(doc, step, { set: { 'repeat.phase': 'working' } })
  const now = await bergaRequests().findOne({ _id: doc._id })
  const current = now?.steps[step.index]

  // A stop or a limit that landed while the attempt was starting must still reach its Task.
  if (now?.status !== 'running' || current?.status === 'stopped' || current?.repeat?.end)
    await stopTask(doc, step)
}

/** The checks failed for good: another attempt, or the limit that forbids it. */
async function afterFailure(doc: BergaRequestDoc, step: Repeating, failed: string[]) {
  // Its usage is recorded when the turn ends, and a new attempt must not overlap it.
  if (await isBusy(doc, step)) return false
  const { attempts } = step.repeat
  const cost = await measure(doc, step)

  if (attempts.length >= step.until.maxAttempts)
    return endRepeat(doc, step, 'attempts', cost.fields)
  if (cost.over) return endRepeat(doc, step, 'cost', cost.fields)
  if (!cost.complete) return endRepeat(doc, step, 'cost_unknown')
  if (doc.pausedAt) return false
  const now = new Date()
  const claimed = await moveRepeat(doc, step, {
    set: {
      ...cost.fields,
      'repeat.phase': 'sending',
      'repeat.sentAt': now,
      [`repeat.attempts.${String(attempts.length)}`]: { startedAt: now },
    },
    unset: ['repeat.reading', 'repeat.outcome', 'repeat.misses', 'repeat.missedAt'],
    where: { pausedAt: { $exists: false }, expiringAt: { $exists: false } },
  })

  if (!claimed) return false
  await sendAttempt(
    doc,
    {
      ...step,
      repeat: { ...step.repeat, phase: 'sending', attempts: [...attempts, { startedAt: now }] },
    },
    failed,
  )

  return true
}

/** An attempt recorded by a worker that died before its message was known to have left. */
async function resumeSending(doc: BergaRequestDoc, step: Repeating) {
  if (doc.pausedAt || since(step.repeat.sentAt) < LIMITS.startLeaseMs) return false
  if (await isBusy(doc, step)) return moveRepeat(doc, step, { set: { 'repeat.phase': 'working' } })
  const claimed = await moveRepeat(doc, step, {
    set: { 'repeat.sentAt': new Date() },
    where: {
      [`steps.${String(step.index)}.repeat.sentAt`]: step.repeat.sentAt,
      pausedAt: { $exists: false },
    },
  })

  if (claimed) await sendAttempt(doc, step, step.repeat.attempts.at(-2)?.check?.failed ?? [])

  return claimed
}

async function missed(doc: BergaRequestDoc, step: Repeating, error: unknown) {
  const misses = (step.repeat.misses ?? 0) + 1

  logError('berga.dispatch.checks_unreadable', error, { request_id: doc._id, step: step.index })
  if (misses >= UNTIL_LIMITS.misses) return endRepeat(doc, step, 'unreadable')
  await moveRepeat(doc, step, {
    set: { 'repeat.misses': misses, 'repeat.missedAt': new Date() },
    unset: ['repeat.reading'],
  })

  return false
}

/** Reads GitHub and decides only on two equal readings in a row. */
async function verify(doc: BergaRequestDoc, step: Repeating, task: AgentConversation) {
  const { reading: last, missedAt, installationId } = step.repeat

  if (since(last?.at) < UNTIL_LIMITS.readGapMs || since(missedAt) < UNTIL_LIMITS.readGapMs)
    return false
  let reading

  try {
    if (!(await untilDeps.mayRead(task, installationId, step.until)))
      throw new Error('The GitHub connection is no longer available to this Task.')
    reading = await untilDeps.readChecks(installationId, step.until)
  } catch (error) {
    return missed(doc, step, error)
  }
  const { id, state, sha, failed } = reading
  const at = new Date()

  if (state === 'pending' || last?.id !== id) {
    await moveRepeat(doc, step, {
      set: {
        'repeat.reading': { id, state, at },
        [attemptField(step, 'check')]: { state, sha, failed, at },
      },
      unset: ['repeat.misses', 'repeat.missedAt'],
    })

    return false
  }
  if (state === 'failed') return afterFailure(doc, step, failed)
  const { outcome } = step.repeat

  return endRepeat(doc, step, 'met', {
    ...(await measure(doc, step)).fields,
    ...(outcome ? { outcome } : {}),
  })
}

/** Takes a repeating step as far as it can go now; returns whether anything changed. */
export async function checkRepeat(doc: BergaRequestDoc, step: StoredStep, task: AgentConversation) {
  if (!isRepeating(step) || !isLive(step)) return false
  const report = task.taskReport

  if (report && report.id !== step.reportId && (await ingestReport(doc, step, report))) return true
  if (step.status === 'running' && step.repeat.phase === 'verifying') return verify(doc, step, task)
  if (step.repeat.phase === 'sending') return resumeSending(doc, step)
  const cost = await measure(doc, step)

  if (cost.over) return endRepeat(doc, step, 'cost', cost.fields)
  // A Task that went quiet without a report ends its attempt: the checks decide, not the silence.
  if (step.status === 'running' && (await hasStopped(doc, step, task)))
    return moveRepeat(doc, step, { set: { 'repeat.phase': 'verifying' } })

  return false
}
