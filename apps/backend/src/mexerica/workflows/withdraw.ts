// Workflows (MEP-1582): taking back the wake-up an agent step left in the reminders when its run is
// cancelled or paused, and refusing to deliver one the run no longer waits for.
import { ObjectId } from 'mongodb'

import { cancelReminder, reminders } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { workflowRuns } from './store'
import { isFirstWakeUp } from './transitions'

import type { WorkflowRun } from './store'
import type { Reminder } from '@/lib/agent/reminders'

const PREFIX = 'wf-'
const EFFECT_KEY = /^([a-f0-9]{24}):/u

export const stageReminderKey = (effectKey: string) => `${PREFIX}${effectKey}`

/** `none`: no wake-up exists. `withdrawn`: the Bot never starts. `started`: it may already work. */
export type Withdrawal = 'none' | 'withdrawn' | 'started'

/** A failure here counts as `started`: the delivery still refuses a wake-up nobody waits for. */
export async function withdrawStageReminder(
  run: Pick<WorkflowRun, '_id' | 'definitionSnapshot'>,
  effectKey: string,
): Promise<Withdrawal> {
  const { createdBy: userId, sessionId } = run.definitionSnapshot

  try {
    const found = await reminders().findOne(
      { userId, dedupeKey: stageReminderKey(effectKey) },
      { projection: { status: 1 } },
    )

    if (!found) return 'none'
    if (found.status === 'cancelled') return 'withdrawn'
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

/**
 * The delivery's last look before it wakes the Bot: a wake-up whose run ended, paused or moved on is
 * settled as cancelled and starts no turn. It covers one created or claimed while that happened.
 */
export async function skipStaleWorkflowAlarm(
  reminder: Pick<Reminder, '_id' | 'kind' | 'dedupeKey' | 'teamId' | 'attempts'>,
  now: Date,
): Promise<boolean> {
  if (reminder.kind !== 'alarm' || !reminder.dedupeKey?.startsWith(PREFIX)) return false
  const effectKey = reminder.dedupeKey.slice(PREFIX.length)
  const runId = EFFECT_KEY.exec(effectKey)?.[1]

  if (!runId) return false
  const run = await workflowRuns().findOne({ _id: new ObjectId(runId), teamId: reminder.teamId })

  if (run?.status === 'running' && run.pendingEffectKey === effectKey) return false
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
