// Mexerica (MEP-781): a short history of a cron Trigger's runs that went wrong, so the Agenda
// still shows each one, and why, after a later run succeeds and clears `missedRunAt`.
import { parseUtcCron } from '@/lib/cron'

import type { AgentTrigger, TriggerRunAnomaly, TriggerRunAnomalyReason } from './trigger-db-types'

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

/**
 * What a queued message keeps of a scheduled fire: its Trigger and, when known, its slot. Mexerica
 * (MEP-1912): a fire by place is the owner's own rule too, with nobody else's words and no slot, so
 * it runs under the same limits: nobody is there to ask, and only what they allowed runs alone.
 */
export const scheduledFireStamp = (
  trigger?: { id: string; kind?: string },
  scheduledFor?: string,
) =>
  trigger?.kind === 'scheduled' || trigger?.kind === 'place'
    ? { scheduledTriggerId: trigger.id, ...(scheduledFor ? { scheduledFor } : {}) }
    : trigger?.kind === 'manual'
      ? { manualFire: true as const }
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
