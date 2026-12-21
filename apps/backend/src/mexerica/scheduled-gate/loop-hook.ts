// Mexerica (MEP-1207): loop alarm dispatch hook for scheduled zero-token gate checks.
// When a loop's gate skips, the reminder is settled as delivered (`skippedByGate: true`)
// without calling `startConversationTurn` (0 tokens spent).
import { reminders } from '@/lib/agent/reminders'
import { logEvent } from '@/lib/observability'
import { loops } from '@/mexerica/loops/store'

import { evaluateScheduledGate } from './evaluate'

import type { Reminder } from '@/lib/agent/reminders'
import type { GateEvaluationContext, ScheduledGate } from './types'
import type { ObjectId } from 'mongodb'

type LoopGateRow = { _id: ObjectId; userId: string; scheduledGate?: ScheduledGate }

export type LoopHookDeps = {
  findLoop?: (reminderId: string) => Promise<LoopGateRow | null>
  markSkipped?: (reminderId: ObjectId, now: Date) => Promise<void>
  /** Receives the fixed sentence of a reads gate that passed, to add to the waking prompt. */
  onPass?: (note: string) => void
}

export async function skipLoopAlarmByGate(
  reminder: Pick<Reminder, '_id' | 'kind' | 'dedupeKey'>,
  now: Date,
  overrides: Partial<Omit<GateEvaluationContext, 'ownerUserId' | 'source' | 'sourceId'>> = {},
  deps: LoopHookDeps = {},
): Promise<boolean> {
  if (reminder.kind !== 'alarm' || !reminder.dedupeKey?.startsWith('loop-')) {
    return false
  }
  const reminderId = reminder._id.toHexString()
  const loop = deps.findLoop
    ? await deps.findLoop(reminderId)
    : await loops().findOne({ reminderId }, { projection: { _id: 1, userId: 1, scheduledGate: 1 } })

  if (!loop?.scheduledGate) return false

  const loopId = loop._id.toHexString()
  const result = await evaluateScheduledGate(loop.scheduledGate, {
    ownerUserId: loop.userId,
    source: 'loop',
    sourceId: loopId,
    ...overrides,
  })

  if (result.decision !== 'skip') {
    if (result.wakeNote) deps.onPass?.(result.wakeNote)

    return false
  }

  if (deps.markSkipped) {
    await deps.markSkipped(reminder._id, now)
  } else {
    await reminders().updateOne(
      { _id: reminder._id, status: 'pending' },
      {
        $set: {
          status: 'delivered',
          skippedByGate: true,
          dispatchedAt: now,
          ackedAt: now,
        },
        $unset: { lastError: '' },
      },
    )
  }
  logEvent(
    result.errored ? 'warn' : 'info',
    result.errored ? 'mexerica.loop.gate_error' : 'mexerica.loop.skipped_by_gate',
    {
      loop_id: loopId,
      reminder_id: reminderId,
      gate_kind: result.kind,
      reason: result.reason,
    },
  )

  return true
}
