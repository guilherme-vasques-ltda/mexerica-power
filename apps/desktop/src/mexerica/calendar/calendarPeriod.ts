import { addDays, sameDay, startOfDay, startOfWeek } from '../../views/triggers/calendar/model.ts'

import type { ScheduleViewMode } from '../../views/triggers/calendar/model.ts'

export type CalendarViewMode = ScheduleViewMode | 'upcoming'

export function calendarDays(mode: CalendarViewMode, day: Date): Date[] {
  if (mode === 'day') return [startOfDay(day)]
  if (mode === 'upcoming') return Array.from({ length: 7 }, (_, index) => addDays(day, index))
  if (mode === 'week') {
    const first = startOfWeek(day)

    return Array.from({ length: 7 }, (_, index) => addDays(first, index))
  }
  const firstOfMonth = new Date(day.getFullYear(), day.getMonth(), 1)
  const lastOfMonth = new Date(day.getFullYear(), day.getMonth() + 1, 0)
  const first = startOfWeek(firstOfMonth)
  const cells = Math.ceil((firstOfMonth.getDay() + lastOfMonth.getDate()) / 7) * 7

  return Array.from({ length: cells }, (_, index) => addDays(first, index))
}

/** The hour labels beside the grid: `--gutter` in CalendarTimeGrid. */
export const GUTTER_WIDTH = 56
/** From this width, hour labels aside, the week always shows its seven days. */
const FULL_WEEK_WIDTH = 720 - GUTTER_WIDTH
/**
 * A column this wide still shows the time and the start of a title, and more of it than the seven
 * columns at 720px do. Any wider than 110px and six days would never fit below 720px.
 */
const DAY_WIDTH = 104

/** The days of the week to lay out in `width`: a run of three or more around `day`, or `day` alone. */
export function visibleDays(width: number, week: Date[], day: Date): Date[] {
  if (week.length === 1 || width >= FULL_WEEK_WIDTH) return week
  const chosen = week.findIndex((date) => sameDay(date, day))
  const fit = Math.floor(width / DAY_WIDTH)
  const count = fit < 3 ? 1 : fit
  const first = Math.min(Math.max(chosen - Math.floor((count - 1) / 2), 0), week.length - count)

  return week.slice(first, first + count)
}

export function shiftCalendarPeriod(mode: ScheduleViewMode, day: Date, direction: -1 | 1): Date {
  if (mode !== 'month') return addDays(day, direction * (mode === 'week' ? 7 : 1))
  const target = new Date(day.getFullYear(), day.getMonth() + direction, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()

  return addDays(target, Math.min(last, day.getDate()) - 1)
}

export const HOUR_HEIGHT = 56
export const BLOCK_HEIGHT = 26

export function timeGrid(columns: { key: string; start: Date }[][], now?: Date) {
  const hours = columns.flat().map((row) => row.start.getHours())

  // A clock before dawn must not push every scheduled item below the fold.
  const earliest = hours.length ? Math.min(...hours) : undefined

  if (now) hours.push(now.getHours())
  let first = hours.length ? Math.max(0, Math.min(...hours) - 1) : 8
  let last = hours.length ? Math.min(24, Math.max(...hours) + 2) : 17

  if (last - first < 9) {
    last = Math.min(24, first + 9)
    first = Math.max(0, last - 9)
  }
  if (earliest === undefined) {
    first = Math.min(first, 8)
    last = Math.max(last, 17)
  }
  const heights = Array.from({ length: last - first }, () => HOUR_HEIGHT)
  const local = new Map<string, [number, number]>()

  for (const column of columns) {
    const bottoms = new Map<number, number>()

    for (const row of [...column].sort((a, b) => a.start.getTime() - b.start.getTime())) {
      const hour = row.start.getHours() - first
      const top = Math.max(
        (row.start.getMinutes() / 60) * HOUR_HEIGHT,
        (bottoms.get(hour) ?? -Infinity) + 2,
      )

      bottoms.set(hour, top + BLOCK_HEIGHT)
      heights[hour] = Math.max(heights[hour], Math.ceil(top + BLOCK_HEIGHT + 2))
      local.set(row.key, [hour, top])
    }
  }
  const offsets = heights.map((_, index) => heights.slice(0, index).reduce((a, b) => a + b, 0))
  const at = (hour: number, minutes: number) => offsets[hour - first] + (minutes / 60) * HOUR_HEIGHT

  return {
    hours: offsets.map((top, index) => ({ hour: first + index, top })),
    height: offsets.length ? offsets[offsets.length - 1] + heights[heights.length - 1] : 0,
    tops: new Map([...local].map(([key, [hour, top]]) => [key, offsets[hour] + top])),
    now: now && at(now.getHours(), now.getMinutes()),
    initialTop: at(Math.max(first, earliest === undefined ? 8 : earliest - 2), 0),
  }
}
