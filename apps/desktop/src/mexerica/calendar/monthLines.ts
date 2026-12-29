import { isAutomationEvent } from './calendarData.ts'
import { isUpcomingEvent } from './upcoming.ts'

import type { CalendarEvent } from './calendarData.ts'

function groupedTrigger(row: CalendarEvent, now: Date) {
  return isAutomationEvent(row) && isUpcomingEvent(row, now) ? row.trigger.id : undefined
}

/** The input is one local day's filtered events, already in time order. */
export function monthLines(rows: readonly CalendarEvent[], now: Date) {
  const schedules = new Map<string, { first: CalendarEvent; count: number }>()

  for (const row of rows) {
    const trigger = groupedTrigger(row, now)

    if (trigger === undefined) continue
    const entry = schedules.get(trigger)

    if (entry) entry.count += 1
    else schedules.set(trigger, { first: row, count: 1 })
  }

  return rows.flatMap((row) => {
    const trigger = groupedTrigger(row, now)
    const entry = trigger === undefined ? undefined : schedules.get(trigger)

    if (!entry || entry.count < 4) return [{ key: row.key, row, count: 1 }]
    if (row !== entry.first) return []

    return [{ key: `group:${row.key}`, row, count: entry.count }]
  })
}
