import { parseUtcCron } from '@/lib/cron'

import { scheduledAnomalyId } from '@/lib/agent/trigger-run-anomalies'

import type { TriggerRunAnomaly } from '@/lib/agent/trigger-run-anomalies'

/** The longest window one read covers: a month view with the days around it. */
export const MAX_WINDOW_DAYS = 45
export const MAX_RUNS_PER_AUTOMATION = 400
export const MAX_RUNS = 4000

export type CalendarTrigger = {
  id?: string
  source?: 'user' | 'agent' | 'automation'
  name: string
  triggerType: string
  cronExpression?: string
  timeZone?: string
  enabled: boolean
  targetSessionId?: string
  scheduleDescription?: string
  canManage?: boolean
  createdAt: Date
  expiresAt?: Date
  lastFiredAt?: Date
  missedRunAt?: Date
  failedRunCount?: number
  runAnomalies?: TriggerRunAnomaly[]
}

export type RunState = 'upcoming' | 'past' | 'missed' | 'failed'

export type CalendarRun = {
  automationId: string
  at: string
  state: RunState
  /** MEP-781: on a missed run whose cause was recorded. Older clients ignore it. */
  reason?: NonNullable<TriggerRunAnomaly['reason']>
  /** MEP-781: the stable id of the history entry a missed run comes from. */
  anomalyId?: string
}

const MINUTE = 60_000
const sameMinute = (a: Date | undefined, b: Date) =>
  a !== undefined && Math.floor(a.getTime() / MINUTE) === Math.floor(b.getTime() / MINUTE)

const sameInstant = (a: Date | undefined, b: Date) => a?.getTime() === b.getTime()

/**
 * `missedRunAt` from before the run history, or one the history already places elsewhere: a
 * Run now, or a late fire pinned to the time it was due.
 */
function legacyMissedRunAt(trigger: CalendarTrigger): Date | undefined {
  const { missedRunAt } = trigger

  if (!missedRunAt) return undefined
  const known = trigger.runAnomalies?.some(
    (entry) => sameInstant(entry.at, missedRunAt) || sameInstant(entry.firedAt, missedRunAt),
  )

  return known ? undefined : missedRunAt
}

/**
 * Where a run stands. The server keeps no log of every fire: only the latest one, the latest
 * failure, and a short history of the runs that went wrong (MEP-781), so an earlier time with
 * none of those reads as past, not as done.
 */
function stateOf(
  trigger: CalendarTrigger,
  at: Date,
  now: Date,
): Pick<CalendarRun, 'state' | 'reason' | 'anomalyId'> {
  if (at.getTime() > now.getTime()) return { state: 'upcoming' }
  // Only an entry kept under this very slot: a fire that took no slot (a Run now, or one
  // queued before slots were carried whose schedule changed since) never marks one.
  const slot = scheduledAnomalyId(at)
  const entry = trigger.runAnomalies?.find((anomaly) => anomaly.id === slot)

  if (entry)
    return {
      state: 'missed',
      anomalyId: entry.id,
      ...(entry.reason ? { reason: entry.reason } : {}),
    }
  if (sameMinute(legacyMissedRunAt(trigger), at)) return { state: 'missed' }
  if ((trigger.failedRunCount ?? 0) > 0 && sameMinute(trigger.lastFiredAt, at))
    return { state: 'failed' }

  return { state: 'past' }
}

/** Every scheduled time of the enabled cron automations between `from` and `to`. */
export function automationRuns(
  triggers: CalendarTrigger[],
  from: Date,
  to: Date,
  now: Date,
): { runs: CalendarRun[]; truncated: boolean } {
  const runs: CalendarRun[] = []
  let truncated = false

  for (const trigger of triggers) {
    if (
      !trigger.id ||
      !trigger.enabled ||
      trigger.triggerType !== 'cron' ||
      !trigger.cronExpression
    )
      continue
    const start = new Date(Math.max(from.getTime(), trigger.createdAt.getTime()) - 1)
    const end = Math.min(to.getTime(), trigger.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY)
    let interval

    try {
      interval = parseUtcCron(trigger.cronExpression, start, trigger.timeZone)
    } catch {
      continue
    }
    for (let count = 0; ; count++) {
      if (count >= MAX_RUNS_PER_AUTOMATION || runs.length >= MAX_RUNS) {
        truncated = true
        break
      }
      const at = interval.next().toDate()

      if (at.getTime() > end) break
      runs.push({
        automationId: trigger.id,
        at: at.toISOString(),
        ...stateOf(trigger, at, now),
      })
    }
  }

  runs.sort((a, b) => a.at.localeCompare(b.at))

  return { runs, truncated }
}

export function calendarAutomation(trigger: CalendarTrigger) {
  return {
    id: trigger.id,
    name: trigger.name,
    ...(trigger.source ? { source: trigger.source } : {}),
    enabled: trigger.enabled,
    canManage: trigger.canManage === true,
    targetSessionId: trigger.targetSessionId ?? null,
    scheduleDescription: trigger.scheduleDescription ?? null,
    cronExpression: trigger.cronExpression ?? null,
    timeZone: trigger.timeZone ?? null,
    // MEP-781: every recorded run that went wrong, a Run now included, oldest first.
    anomalies: (trigger.runAnomalies ?? []).map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      at: entry.at.toISOString(),
      reason: entry.reason ?? null,
    })),
  }
}
