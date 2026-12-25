import { byStart, isAutomationEvent, isLoopEvent } from './calendarData.ts'

import type { CalendarEvent, CalendarOccurrence } from './calendarData.ts'
import type { LoopOccurrence } from './calendarLoops.ts'

export type UpcomingEvent = CalendarOccurrence | LoopOccurrence

export function isUpcomingEvent(row: CalendarEvent, now: Date): row is UpcomingEvent {
  return (
    (isAutomationEvent(row) || isLoopEvent(row)) && row.status === 'scheduled' && row.start > now
  )
}

export function groupUpcoming(rows: CalendarEvent[], now: Date) {
  const routines = new Map<string, { row: UpcomingEvent; count: number }>()

  for (const row of rows.filter((event) => isUpcomingEvent(event, now)).sort(byStart)) {
    const key = isAutomationEvent(row) ? `trigger:${row.trigger.id}` : `loop:${row.loop.id}`
    const current = routines.get(key)

    if (current) current.count += 1
    else routines.set(key, { row, count: 1 })
  }

  return [...routines.values()]
}
