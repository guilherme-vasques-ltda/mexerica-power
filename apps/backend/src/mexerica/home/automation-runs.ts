import { parseUtcCron } from '@/lib/cron'

/** The longest window one read covers: a month view with the days around it. */
export const MAX_WINDOW_DAYS = 45
export const MAX_RUNS_PER_AUTOMATION = 400
export const MAX_RUNS = 4000

export type CalendarTrigger = {
  id?: string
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
}

export type RunState = 'upcoming' | 'past' | 'missed' | 'failed'

export type CalendarRun = { automationId: string; at: string; state: RunState }

const MINUTE = 60_000
const sameMinute = (a: Date | undefined, b: Date) =>
  a !== undefined && Math.floor(a.getTime() / MINUTE) === Math.floor(b.getTime() / MINUTE)

/**
 * Where a run stands. The server keeps no log of every fire, only the latest one and the latest
 * that never ran, so an earlier time reads as past, not as done.
 */
function stateOf(trigger: CalendarTrigger, at: Date, now: Date): RunState {
  if (at.getTime() > now.getTime()) return 'upcoming'
  if (sameMinute(trigger.missedRunAt, at)) return 'missed'
  if ((trigger.failedRunCount ?? 0) > 0 && sameMinute(trigger.lastFiredAt, at)) return 'failed'

  return 'past'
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
        state: stateOf(trigger, at, now),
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
    enabled: trigger.enabled,
    canManage: trigger.canManage === true,
    targetSessionId: trigger.targetSessionId ?? null,
    scheduleDescription: trigger.scheduleDescription ?? null,
    cronExpression: trigger.cronExpression ?? null,
    timeZone: trigger.timeZone ?? null,
  }
}
