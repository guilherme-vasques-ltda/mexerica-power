import { addDays, startOfDay, startOfWeek } from '../../views/triggers/calendar/model.ts'

import type { ScheduleViewMode } from '../../views/triggers/calendar/model.ts'

export function calendarDays(mode: ScheduleViewMode, day: Date): Date[] {
  if (mode === 'day') return [startOfDay(day)]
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

export function shiftCalendarPeriod(mode: ScheduleViewMode, day: Date, direction: -1 | 1): Date {
  if (mode !== 'month') return addDays(day, direction * (mode === 'week' ? 7 : 1))
  const target = new Date(day.getFullYear(), day.getMonth() + direction, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()

  return addDays(target, Math.min(last, day.getDate()) - 1)
}
