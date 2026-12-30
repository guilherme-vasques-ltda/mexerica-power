// Workflows (MEP-1582): taking back the wake-up an agent step left in the reminders when its run is
// cancelled or paused, and refusing to deliver one the run no longer waits for.
import { ObjectId } from 'mongodb'

import { cancelReminder, reminders } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { alarmId } from '@/mexerica/todo-policy/continuation'

import { applyStageOutcome } from './machine'
import { mayDeliverReviewedAnswer } from './person-question-access'
import { BOT_MISSING } from './recover'
import { onlyOwnerReads } from './repair/audience'
import { mayRunIn, stepRoom } from './step-bot'
import { workflowRuns } from './store'
import { applyTransition } from './transition-write'
import { isFirstWakeUp } from './transitions'

import type { WorkflowRun } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { Reminder } from '@/lib/agent/reminders'

const PREFIX = 'wf-'
const EFFECT_KEY = /^([a-f0-9]{24}):/u

export const stageReminderKey = (effectKey: string) => `${PREFIX}${effectKey}`

/** `none`: no wake-up exists. `withdrawn`: the Bot never starts. `started`: it may already work. */
export type Withdrawal = 'none' | 'withdrawn' | 'started'

/** A failure here counts as `started`: the delivery still refuses a wake-up nobody waits for. */
export async function withdrawStageReminder(
  run: Pick<WorkflowRun, '_id' | 'teamId' | 'definitionSnapshot' | 'stageIndex' | 'stepBots'>,
  effectKey: string,
): Promise<Withdrawal> {
  const { userId, sessionId } = stepRoom(run)

  try {
    const found = await reminders().findOne(
      { userId, dedupeKey: stageReminderKey(effectKey) },
      { projection: { status: 1, attempts: 1 } },
    )

    if (!found) return 'none'
    // A delivery that had to be repeated may have reached the Bot before it was refused.
    if (found.status === 'cancelled') return found.attempts <= 1 ? 'withdrawn' : 'started'
    await cancelReminder({ userId, sessionId }, found._id.toHexString())

    return 'withdrawn'
  } catch (error) {
    if (!(error instanceof AppError))
      logError('mexerica.workflow.withdraw_failed', error, { run_id: run._id.toHexString() })

    return 'started'
  }
}

/** The Bot was never woken by this key, so the cancelled run stops saying it may still finish. */
export async function settleNotStarted(
  run: Pick<WorkflowRun, '_id' | 'teamId' | 'attempt' | 'round'>,
  effectKey: string,
  now: Date,
): Promise<WorkflowRun | null> {
  return workflowRuns().findOneAndUpdate(
    {
      _id: run._id,
      teamId: run.teamId,
      'cancelledStage.effectKey': effectKey,
      'cancelledStage.settled': { $exists: false },
    },
    {
      $set: {
        updatedAt: now,
        ...(isFirstWakeUp(run) ? { 'cancelledStage.settled': 'not_started' as const } : {}),
      },
      ...(isFirstWakeUp(run) ? {} : { $unset: { cancelledStage: '' as const } }),
      $inc: { version: 1 },
    },
    { returnDocument: 'after' },
  )
}

/** Repairs and reviewed answers stay in a conversation only the intended owner reads. */
async function pausedForReaders(run: WorkflowRun, now: Date): Promise<boolean> {
  if (
    (!run.repair || (await onlyOwnerReads(stepRoom(run)))) &&
    (await mayDeliverReviewedAnswer(run))
  )
    return false
  const paused = applyStageOutcome(run, run.definitionSnapshot, 'block', now, 'conversation_shared')

  if (paused.ok) await applyTransition(run, paused.state, now)

  return true
}

/** The Bot's owner lost their access since: the step fails, so someone else can go on with it. */
async function failedWithoutAccess(run: WorkflowRun, now: Date): Promise<boolean> {
  if (await mayRunIn(run.projectId, stepRoom(run))) return false
  const failed = applyStageOutcome(run, run.definitionSnapshot, 'fail', now, BOT_MISSING)

  if (failed.ok) await applyTransition(run, failed.state, now)

  return true
}

/** The step a wake-up belongs to: whether its run still waits for it, or null when it is no step. */
async function stepOf(reminder: Pick<Reminder, 'kind' | 'dedupeKey' | 'teamId'>, now: Date) {
  if (reminder.kind !== 'alarm' || !reminder.dedupeKey?.startsWith(PREFIX)) return null
  const effectKey = reminder.dedupeKey.slice(PREFIX.length)
  const runId = EFFECT_KEY.exec(effectKey)?.[1]

  if (!runId) return null
  const run = await workflowRuns().findOne({ _id: new ObjectId(runId), teamId: reminder.teamId })
  const waited =
    run?.status === 'running' &&
    run.pendingEffectKey === effectKey &&
    !(await pausedForReaders(run, now)) &&
    !(await failedWithoutAccess(run, now))

  return { effectKey, runId, run, waited }
}

/**
 * The delivery's last look before it wakes the Bot: a wake-up whose run ended, paused or moved on is
 * settled as cancelled and starts no turn. It covers one created or claimed while that happened.
 */
export async function skipStaleWorkflowAlarm(
  reminder: Pick<Reminder, '_id' | 'kind' | 'dedupeKey' | 'teamId' | 'attempts'>,
  now: Date,
): Promise<boolean> {
  const step = await stepOf(reminder, now)

  if (!step || step.waited) return false
  const { effectKey, runId, run } = step

  await reminders().updateOne(
    { _id: reminder._id, status: 'pending' },
    { $set: { status: 'cancelled' }, $unset: { lastError: '' } },
  )
  // An earlier attempt may have handed the turn over before it could be recorded.
  if (run && reminder.attempts <= 1) await settleNotStarted(run, effectKey, now)
  logEvent('info', 'mexerica.workflow.alarm_skipped', {
    run_id: runId,
    reminder_id: reminder._id.toHexString(),
  })

  return true
}

/**
 * A busy conversation queues the wake-up, so its turn looks again as it starts: the steps nobody
 * waits for any more are dropped from it, and everything else in the turn runs. The messages already
 * left the queue, so a failed look keeps them all: one wake-up too many loses nobody's message.
 */
export async function liveWorkflowSteps(
  messages: PendingUserMessage[],
  now = new Date(),
): Promise<PendingUserMessage[]> {
  const ids = messages.flatMap((message) => alarmId(message) ?? [])

  if (ids.length === 0) return messages
  const dropped = new Set<string>()

  try {
    const rows = await reminders()
      .find({
        _id: { $in: ids.map((id) => new ObjectId(id)) },
        kind: 'alarm',
        dedupeKey: { $regex: `^${PREFIX}` },
      })
      .toArray()

    for (const row of rows) {
      const step = await stepOf(row, now)

      if (!step || step.waited) continue
      const id = row._id.toHexString()

      dropped.add(id)
      // One tried before may have reached the Bot, so it is not called unstarted.
      const tried = messages.some((message) => message.attempts && alarmId(message) === id)

      if (step.run && row.attempts <= 1 && !tried)
        await settleNotStarted(step.run, step.effectKey, now)
      logEvent('info', 'mexerica.workflow.queued_step_dropped', {
        run_id: step.runId,
        reminder_id: id,
      })
    }
  } catch (error) {
    logError('mexerica.workflow.queued_step_check_failed', error)
  }

  return messages.filter((message) => !dropped.has(alarmId(message) ?? ''))
}
