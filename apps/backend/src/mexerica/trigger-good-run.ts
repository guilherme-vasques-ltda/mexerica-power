// Mexerica (MEP-1627): the latest fire of a Trigger whose turn ran to its end. `lastRunAt` cannot
// say it: it also moves for a turn that was stopped, that waits for someone or that lost its runtime.
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { firesBySlot } from '@/lib/agent/trigger-missed-runs'
import { logError } from '@/lib/observability'

import type { Delivered } from '@/lib/agent/trigger-missed-runs'

/** Why the outcome a runtime kept of a turn says that it stopped; nothing for one that failed. */
export function stopReasonOf(outcome: unknown): string | undefined {
  if (!(outcome instanceof Object)) return undefined
  const { stopReason, result, error } = outcome as {
    stopReason?: string
    result?: { stopReason?: string }
    error?: unknown
  }

  return error ? undefined : (result?.stopReason ?? stopReason)
}

/** Whether it ran to its end. */
export const endedWell = (outcome: unknown) => stopReasonOf(outcome) === 'end_turn'

/**
 * One fire that finished. One settled late never replaces a newer one. Never throws: the run
 * happened whether or not this is written.
 */
export async function recordGoodRun(triggerId: string, startedAt = new Date()): Promise<void> {
  await agentTriggers()
    .updateOne(
      {
        _id: new ObjectId(triggerId),
        $or: [{ lastGoodRun: { $exists: false } }, { 'lastGoodRun.startedAt': { $lt: startedAt } }],
      },
      { $set: { lastGoodRun: { startedAt, endedAt: new Date() } } },
    )
    .catch((error: unknown) => {
      logError('mexerica.trigger.good_run_record_failed', error, { trigger_id: triggerId })
    })
}

/** The fires a turn answered. Called only when that turn is known to have finished. */
export async function recordGoodRuns(messages: readonly Delivered[]): Promise<void> {
  for (const { id, startedAt } of firesBySlot(messages)) await recordGoodRun(id, startedAt)
}
