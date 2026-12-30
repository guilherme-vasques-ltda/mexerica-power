// A generic agent step does not identify the external operation its Bot may have performed.
import { reminders } from '@/lib/agent/reminders'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { stepRoom } from './step-bot'
import { stageReminderKey } from './withdraw'

import type { StageFailure } from './policy'
import type { WorkflowRun } from './store'

/** Old pauses dropped the pending key. Look at the wake-up the server actually attempted. */
export async function recoveryFailure(run: WorkflowRun): Promise<StageFailure | undefined> {
  if (run.failure || run.status !== 'paused') return run.failure
  const stage = run.definitionSnapshot.stages[run.stageIndex]
  const latest = run.history.at(-1)

  if (stage?.kind !== 'agent_step' || latest?.from !== 'running') return undefined
  if (run.repair && run.reason === 'conversation_shared') return undefined
  const { teamId, userId, sessionId } = stepRoom(run)
  const interrupted = { stageKey: stage.key, cause: 'interrupted' as const, at: latest.at }

  if (latest.outcome === 'block' && run.reason === 'blocked') return interrupted

  try {
    const wake = await reminders().findOne(
      { teamId, userId, sessionId, dedupeKey: stageReminderKey(run.idempotencyKey) },
      { projection: { attempts: 1, status: 1 } },
    )

    if (
      !wake ||
      (wake.status === 'pending' && wake.attempts === 0) ||
      (wake.status === 'cancelled' && wake.attempts <= 1)
    )
      return undefined
  } catch (error) {
    logError('mexerica.workflow.repeat_check_failed', error, { run_id: run._id.toHexString() })
  }

  return interrupted
}

type RepeatChoice = 'retry' | 'handoff'

/** Links an explicit decision to this run, stage, attempt, round, version and recovery action. */
export function repeatCheck(
  run: WorkflowRun,
  failure: StageFailure | undefined,
  choice: RepeatChoice,
): string | undefined {
  if (!failure) return undefined
  if (failure.cause === 'bot_missing' && run.attempt === 0 && !run.round) return undefined

  return `${run.idempotencyKey}:${String(run.version)}:${choice}`
}

export function assertRepeat(check?: string, confirmed?: string): void {
  if (check && check !== confirmed)
    throw new AppError(
      409,
      'workflow_repeat_check_required',
      'Check what the previous attempt did and confirm before repeating this step',
    )
}
