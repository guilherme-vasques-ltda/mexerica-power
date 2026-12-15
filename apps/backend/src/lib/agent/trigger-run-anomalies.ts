// Mexerica (MEP-781): a short history of a cron Trigger's runs that went wrong, so the Agenda
// still shows each one, and why, after a later run succeeds and clears `missedRunAt`.
import { ObjectId } from 'mongodb'

import { parseUtcCron } from '@/lib/cron'

import type { AgentTrigger, TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'
import type { Collection } from 'mongodb'

export type { TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'

/** Entries kept per Trigger. The oldest, by the time it was due, is dropped first. */
export const MAX_RUN_ANOMALIES = 20

/** The latest scheduled time at or before `at`, or null for an unparseable schedule. */
export function latestOccurrenceAtOrBefore(
  cronExpression: string,
  timeZone: string | undefined,
  at: Date,
): Date | null {
  try {
    // prev() is strictly earlier than its start, so start one second after `at`.
    const start = new Date(Math.floor(at.getTime() / 1000) * 1000 + 1000)

    return parseUtcCron(cronExpression, start, timeZone).prev().toDate()
  } catch {
    return null
  }
}

/** A delivered fire, as its message tells it: when it arrived and whether the schedule sent it. */
export type DroppedFire = { firedAt: Date; scheduled: boolean; messageId?: string }

/** A fire's message: `id` is one per fire, redeliveries too; `scheduledTriggerId` marks a scheduled fire. */
export type FireMessage = { receivedAt: string; id?: string; scheduledTriggerId?: string }

export const droppedFireOf = (triggerId: string, message: FireMessage): DroppedFire => ({
  firedAt: new Date(message.receivedAt),
  scheduled: message.scheduledTriggerId === triggerId,
  ...(message.id ? { messageId: message.id } : {}),
})

/** One scheduled time is one entry, whoever records it and however often. */
export const scheduledAnomalyId = (dueAt: Date) => `scheduled:${dueAt.toISOString()}`

/**
 * The entry for a fire that was delivered and then dropped. A scheduled fire is pinned to the
 * time it was due, so a slow queue or a redelivery lands on the same slot as the sweep would;
 * any other fire of a cron Trigger is a Run now, kept apart under its own message.
 */
export function droppedFireAnomaly(
  trigger: Pick<AgentTrigger, 'cronExpression' | 'timeZone'>,
  fire: DroppedFire,
  reason: TriggerRunAnomalyReason,
): TriggerRunAnomaly {
  const due =
    fire.scheduled && trigger.cronExpression
      ? latestOccurrenceAtOrBefore(trigger.cronExpression, trigger.timeZone, fire.firedAt)
      : null

  if (due)
    return {
      id: scheduledAnomalyId(due),
      kind: 'scheduled',
      at: due,
      firedAt: fire.firedAt,
      reason,
    }
  const kind = fire.scheduled ? 'scheduled' : 'manual'

  return {
    id: `${kind}:fire:${fire.messageId ?? fire.firedAt.toISOString()}`,
    kind,
    at: fire.firedAt,
    firedAt: fire.firedAt,
    reason,
  }
}

/** The `$push` of `runAnomalies` that adds `entry`, keeps the list in due order and caps it. */
export const pushAnomaly = (entry: TriggerRunAnomaly) => ({
  $each: [entry],
  $sort: { at: 1 as const },
  $slice: -MAX_RUN_ANOMALIES,
})

/**
 * Records `entry` on a cron Trigger once, however many replicas or redeliveries report it. A
 * slot first seen as "did not run" and then as cut off after tools keeps the second reason: it
 * is the one that says running it again may repeat what its tools did.
 */
export async function recordRunAnomaly(
  triggers: Pick<Collection<AgentTrigger>, 'updateOne'>,
  triggerId: string,
  entry: TriggerRunAnomaly,
): Promise<void> {
  const _id = new ObjectId(triggerId)
  const added = await triggers.updateOne(
    { _id, triggerType: 'cron', 'runAnomalies.id': { $ne: entry.id } },
    { $push: { runAnomalies: pushAnomaly(entry) } },
  )

  if (added.modifiedCount > 0 || entry.reason !== 'cut-off-after-tools') return
  await triggers.updateOne(
    { _id, runAnomalies: { $elemMatch: { id: entry.id, reason: { $ne: entry.reason } } } },
    { $set: { 'runAnomalies.$.reason': entry.reason } },
  )
}
