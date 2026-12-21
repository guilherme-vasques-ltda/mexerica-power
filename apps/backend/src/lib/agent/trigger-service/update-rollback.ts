import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { agentTriggers, triggerConfigRevisionFilter } from '../trigger-db'
import { writeTrigger } from '../trigger-history'
import { scheduleCronTrigger, unscheduleCronTrigger } from '../trigger-scheduler'

import type { AgentTrigger } from '../trigger-db'
import type { ObjectId, UpdateFilter } from 'mongodb'

export async function rollbackTriggerUpdate(input: {
  _id: ObjectId
  triggerId: string
  trigger: AgentTrigger
  /** What the update wrote, which this puts back to `trigger`. */
  updated: AgentTrigger
  currentConfigRevision: number
  reconcileCron: boolean
  update: UpdateFilter<AgentTrigger>
}): Promise<void> {
  const { _id, triggerId, trigger, updated, currentConfigRevision, reconcileCron, update } = input
  const set: Record<string, unknown> = {}
  const unset: Record<string, ''> = {}

  for (const field of [
    ...Object.keys(update.$set ?? {}),
    ...Object.keys(update.$unset ?? {}),
    ...Object.keys(update.$inc ?? {}),
  ]) {
    const before = trigger[field as keyof AgentTrigger]

    if (before === undefined) unset[field] = ''
    else set[field] = before
  }
  const rolledBack = await writeTrigger(
    {
      before: updated,
      after: trigger,
      by: { actorId: 'system', via: 'rollback' },
      reason: 'Its schedule could not be updated',
    },
    async (session) =>
      (
        await agentTriggers().updateOne(
          { _id, ...triggerConfigRevisionFilter(currentConfigRevision + 1) },
          { $set: set, $unset: unset },
          { session },
        )
      ).matchedCount > 0,
  ).catch((rollbackError: unknown) => {
    logError('agent.trigger.update_rollback_failed', rollbackError, { trigger_id: triggerId })

    return false
  })

  if (rolledBack && reconcileCron) {
    try {
      if (trigger.enabled && trigger.cronExpression) {
        await scheduleCronTrigger(triggerId, trigger.cronExpression, trigger.timeZone)
      } else {
        await unscheduleCronTrigger(triggerId)
      }
    } catch (rollbackError) {
      logError('agent.trigger.scheduler_rollback_failed', rollbackError, {
        trigger_id: triggerId,
      })
    }
  }
}

export async function reconcileUpdatedCronTrigger(input: {
  _id: ObjectId
  triggerId: string
  trigger: AgentTrigger
  updated: AgentTrigger
  currentConfigRevision: number
  reconcileCron: boolean
  update: UpdateFilter<AgentTrigger>
}): Promise<void> {
  const { _id, triggerId, updated, currentConfigRevision, reconcileCron } = input

  try {
    if (reconcileCron) {
      const expression = updated.cronExpression

      if (updated.enabled && expression)
        await scheduleCronTrigger(triggerId, expression, updated.timeZone)
      else await unscheduleCronTrigger(triggerId)

      // If the row was deleted or changed while BullMQ was updating, the
      // other write wins: remove any schedule this call may just have created.
      const stillCurrent = await agentTriggers().findOne(
        { _id, ...triggerConfigRevisionFilter(currentConfigRevision + 1) },
        { projection: { _id: 1 } },
      )

      if (!stillCurrent) {
        await unscheduleCronTrigger(triggerId)
        throw new AppError(
          409,
          'trigger_changed',
          'Trigger changed concurrently; reload it and retry',
        )
      }
    }
  } catch (err) {
    await rollbackTriggerUpdate(input)
    throw err
  }
}
