import { civilOccurrences } from './civilOccurrences.ts'
import { parseV4CronExpression } from './cron-v4.ts'

import type { ScheduleEvent } from './model'
import type { AgentTrigger } from '../../../api'

// Safety valve for pathological schedules (`* * * * *` over the month strip's
// ~18 rendered weeks is ~180k occurrences). Real triggers are hourly at worst
// (~3k over that range, under the cap), so this only ever bites hand-written
// every-minute expressions.
const MAX_OCCURRENCES_PER_TRIGGER = 5000

/**
 * All fire times of `expression` inside [start, end), expanded with the same
 * cron-parser 4.9.0 rules the backend validates expressions with (see
 * ./cron-v4.ts) — so anything the server accepted renders, and anything it
 * rejected quietly renders nothing.
 *
 * The scheduler evaluates every expression in UTC, so these are real UTC
 * instants; the grids draw them on the viewer's clock.
 */
export function cronOccurrencesInRange(
  expression: string,
  start: Date,
  end: Date,
  timeZone = 'UTC',
): Date[] {
  const stepThrough = (from: Date, to: Date) => steppedOccurrences(expression, from, to, timeZone)

  try {
    return civilOccurrences(
      expression,
      timeZone,
      { start, end, limit: MAX_OCCURRENCES_PER_TRIGGER },
      stepThrough,
    )
  } catch {
    return stepThrough(start, end)
  }
}

/** The same fires, one step of cron-parser at a time. */
function steppedOccurrences(expression: string, start: Date, end: Date, timeZone: string): Date[] {
  const occurrences: Date[] = []

  try {
    // currentDate is exclusive, so step back 1ms to include a fire exactly at
    // range start; endDate is inclusive, so drop a fire exactly at range end.
    const interval = parseV4CronExpression(expression, {
      currentDate: new Date(start.getTime() - 1),
      endDate: end,
      tz: timeZone,
    })

    while (occurrences.length < MAX_OCCURRENCES_PER_TRIGGER) {
      const next = interval.next().toDate()

      if (next >= end) break
      occurrences.push(next)
    }
  } catch {
    // Iteration past endDate throws — that is the normal loop exit. A parse
    // failure lands here too and yields no occurrences, matching how an
    // invalid expression never fires.
  }

  return occurrences
}

/**
 * The visible range's events: one per fire time of each cron trigger. Disabled
 * triggers are included with `enabled: false` — they won't fire, but the
 * grids render them hollow (dashed outline) so their schedule stays visible.
 */
export function buildScheduleEvents(
  triggers: AgentTrigger[],
  start: Date,
  end: Date,
): ScheduleEvent[] {
  const events: ScheduleEvent[] = []

  for (const trigger of triggers) {
    if (trigger.triggerType !== 'cron') continue
    const expression = trigger.cronExpression?.trim()

    if (!expression) continue
    for (const fireAt of cronOccurrencesInRange(expression, start, end, trigger.timeZone)) {
      events.push({
        key: `${trigger.id}@${String(fireAt.getTime())}`,
        triggerId: trigger.id,
        name: trigger.name,
        start: fireAt,
        enabled: trigger.enabled,
      })
    }
  }

  return sortEvents(events)
}

/** The grid layouts expect events ordered by start time. */
export function sortEvents(events: ScheduleEvent[]): ScheduleEvent[] {
  return events.sort(
    (a, b) => a.start.getTime() - b.start.getTime() || a.name.localeCompare(b.name),
  )
}

/** The next `count` fire times strictly after `after` — the detail panel's
 *  "Upcoming runs" list. */
export function nextOccurrencesAfter(
  expression: string,
  after: Date,
  count: number,
  timeZone = 'UTC',
): Date[] {
  const occurrences: Date[] = []

  try {
    const interval = parseV4CronExpression(expression, { currentDate: after, tz: timeZone })

    while (occurrences.length < count) occurrences.push(interval.next().toDate())
  } catch {
    // Keep any runs found before the parser ran out of occurrences.
  }

  return occurrences
}
