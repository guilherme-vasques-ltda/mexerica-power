// MEP-793: correlate a positive check with its terminal drop, without keeping the check or its data.
import { ObjectId } from 'mongodb'

import { anomalyOutcome, writeRunAnomaly } from '@/lib/agent/trigger-anomaly-write'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { droppedFireAnomaly, droppedFireOf } from '@/lib/agent/trigger-run-anomalies'
import { logEvent } from '@/lib/observability'

import type { FireMessage, TriggerRunAnomaly } from '@/lib/agent/trigger-run-anomalies'

export async function recordReadsDrop(
  triggerId: string | undefined,
  message: FireMessage,
  reason: NonNullable<TriggerRunAnomaly['readsDrop']>,
): Promise<void> {
  const fields = { trigger_id: triggerId, message_id: message.id, reason }

  if (triggerId && ObjectId.isValid(triggerId) && message.scheduledTriggerId === triggerId) {
    try {
      const fire = droppedFireOf(triggerId, message)
      const entry = { ...droppedFireAnomaly(fire, 'did-not-run'), readsDrop: reason }
      const before = await writeRunAnomaly(
        agentTriggers(),
        { _id: new ObjectId(triggerId), triggerType: 'cron' },
        entry,
        fire.firedAt,
        { runAnomalies: 1 },
      )

      if (!before) return logEvent('info', 'agent.trigger_fire.history_unavailable', fields)
      if (anomalyOutcome(before, entry) === 'too-old')
        return logEvent('info', 'agent.trigger_fire.outside_history', fields)
      if (before.runAnomalies?.some((row) => row.id === entry.id && row.readsDrop)) return
      logEvent('info', 'agent.trigger_fire.dropped', fields)
    } catch {
      // A failed diagnostic must never retry the fire or expose a database error's payload.
      logEvent('warn', 'agent.trigger_fire.history_failed', fields)
    }
  } else logEvent('info', 'agent.trigger_fire.history_unavailable', fields)
}

export async function dropOutsideFire(triggerId: string, id: string, due?: Date) {
  await recordReadsDrop(
    triggerId,
    {
      id,
      scheduledTriggerId: triggerId,
      receivedAt: new Date().toISOString(),
      scheduledFor: due?.toISOString(),
    },
    'check_not_standing',
  )

  return { run: Promise.resolve() }
}
