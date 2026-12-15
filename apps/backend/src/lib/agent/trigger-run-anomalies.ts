// Mexerica (MEP-781): a short history of a cron Trigger's runs that went wrong, so the Agenda
// still shows each one, and why, after a later run succeeds and clears `missedRunAt`.
import { ObjectId } from 'mongodb'

import { parseUtcCron } from '@/lib/cron'

import type { AgentTrigger, TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'
import type { Collection } from 'mongodb'

export type { TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'

/** Entries kept per Trigger. The oldest, by the time it was due, is dropped first. */
export const MAX_RUN_ANOMALIES = 20

const MINUTE = 60_000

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

/**
 * The schedule slot of a fire the scheduler timed at `millis` (BullMQ's `prevMillis`). A
 * Trigger's cron has five fields, so every slot starts a minute; the scheduler only adds a few
 * seconds inside it (`spreadWithinMinute`). Its minute is the slot the sweep reads from the cron.
 */
export const scheduledSlot = (millis: number) => new Date(Math.floor(millis / MINUTE) * MINUTE)

/**
 * How the scheduler fires a cron job: its id makes the fire one however often it is handed
 * over, and its timed slot (`prevMillis`) travels with it, apart from when it arrives.
 */
export const scheduledFireOf = (job: { id?: string; opts: { prevMillis?: number } }) => ({
  runKind: 'scheduled' as const,
  ...(job.id ? { fireId: job.id } : {}),
  ...(typeof job.opts.prevMillis === 'number'
    ? { scheduledFor: scheduledSlot(job.opts.prevMillis) }
    : {}),
})

/** What a queued message keeps of a scheduled fire: its Trigger and, when known, its slot. */
export const scheduledFireStamp = (
  trigger?: { id: string; kind?: string },
  scheduledFor?: string,
) =>
  trigger?.kind === 'scheduled'
    ? { scheduledTriggerId: trigger.id, ...(scheduledFor ? { scheduledFor } : {}) }
    : {}

/** A delivered fire: when it arrived, whether the schedule sent it, and for which slot. */
export type DroppedFire = { firedAt: Date; scheduled: boolean; dueAt?: Date; messageId?: string }

/**
 * A fire's message: `id` is one per fire, redeliveries too; `scheduledTriggerId` marks a
 * scheduled fire and `scheduledFor` its slot, absent on messages queued before it existed.
 */
export type FireMessage = {
  receivedAt: string
  id?: string
  scheduledTriggerId?: string
  scheduledFor?: string
}

export function droppedFireOf(triggerId: string, message: FireMessage): DroppedFire {
  const scheduled = message.scheduledTriggerId === triggerId
  const due = scheduled && message.scheduledFor ? Date.parse(message.scheduledFor) : Number.NaN

  return {
    firedAt: new Date(message.receivedAt),
    scheduled,
    ...(Number.isFinite(due) ? { dueAt: scheduledSlot(due) } : {}),
    ...(message.id ? { messageId: message.id } : {}),
  }
}

/** One scheduled time is one entry, whoever records it and however often. */
export const scheduledAnomalyId = (dueAt: Date) => `scheduled:${dueAt.toISOString()}`

type LegacySchedule = Pick<AgentTrigger, 'cronExpression' | 'timeZone' | 'updatedAt'>

/**
 * The entry for a fire that was delivered and then dropped, under the slot its scheduler gave
 * it. A scheduled fire queued before slots were carried is read against the cron only if the
 * Trigger has not changed since it arrived; otherwise, like a Run now, it is kept under its own
 * message at the time it arrived, and takes no slot.
 */
export function droppedFireAnomaly(
  fire: DroppedFire,
  reason: TriggerRunAnomalyReason,
  legacy?: LegacySchedule | null,
): TriggerRunAnomaly {
  const unchanged = legacy?.cronExpression && legacy.updatedAt.getTime() <= fire.firedAt.getTime()
  const due =
    fire.dueAt ??
    (fire.scheduled && unchanged
      ? latestOccurrenceAtOrBefore(legacy.cronExpression!, legacy.timeZone, fire.firedAt)
      : null)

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

type Triggers = Pick<Collection<AgentTrigger>, 'findOne' | 'findOneAndUpdate' | 'updateOne'>

/**
 * Records a delivered fire that was dropped, and returns the Trigger as it was before when this
 * opened a new entry, so the caller alerts at most once per outage, as before the history.
 *
 * - A new occurrence and `missedRunAt` are one update: the marker never stands without its entry.
 * - An occurrence already kept (by the sweep, another replica or a redelivery) only gains the
 *   time its fire arrived and, if cut off after tools, that stronger reason. It never alerts
 *   again and leaves `missedRunAt` alone, so the marker still names an entry.
 * - A Trigger that is not cron keeps only the marker, as before.
 */
export async function recordDroppedFireOnce(
  triggers: Triggers,
  triggerId: string,
  fire: DroppedFire,
  reason: TriggerRunAnomalyReason,
): Promise<{ before: AgentTrigger | null; entry: TriggerRunAnomaly }> {
  const _id = new ObjectId(triggerId)
  const legacy =
    fire.scheduled && !fire.dueAt
      ? await triggers.findOne(
          { _id },
          { projection: { cronExpression: 1, timeZone: 1, updatedAt: 1 } },
        )
      : null
  const entry = droppedFireAnomaly(fire, reason, legacy)
  const cutOff = reason === 'cut-off-after-tools'
  const added = await triggers.findOneAndUpdate(
    { _id, enabled: true, triggerType: 'cron', 'runAnomalies.id': { $ne: entry.id } },
    // `$max`: replicas writing out of order still leave the marker on the latest loss.
    { $max: { missedRunAt: fire.firedAt }, $push: { runAnomalies: pushAnomaly(entry) } },
    { returnDocument: 'before' },
  )

  if (added) return { before: added, entry }
  const linked = await triggers.updateOne(
    { _id, enabled: true, triggerType: 'cron', 'runAnomalies.id': entry.id },
    {
      $set: {
        'runAnomalies.$[unlinked].firedAt': fire.firedAt,
        ...(cutOff ? { 'runAnomalies.$[kept].reason': reason } : {}),
      },
    },
    {
      arrayFilters: [
        { 'unlinked.id': entry.id, 'unlinked.firedAt': { $exists: false } },
        ...(cutOff ? [{ 'kept.id': entry.id }] : []),
      ],
    },
  )

  if (linked.matchedCount > 0) return { before: null, entry }
  const before = await triggers.findOneAndUpdate(
    { _id, enabled: true, triggerType: { $ne: 'cron' } },
    { $set: { missedRunAt: fire.firedAt } },
    { returnDocument: 'before' },
  )

  return { before, entry }
}
