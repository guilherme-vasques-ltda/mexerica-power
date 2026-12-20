import { clockLabel } from '../clock-format/preference.ts'

import type { ClockFormat } from '../clock-format/preference.ts'

/** Whether a snooze time is in the future and at most one year ahead, as the server requires. */
export function snoozeUntilProblem(until: Date, now = new Date()): 'past' | 'too-far' | null {
  if (Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return 'past'
  const max = new Date(now)

  max.setFullYear(max.getFullYear() + 1)
  if (until.getTime() > max.getTime()) return 'too-far'

  return null
}

/** A Date as the value a `datetime-local` field takes, in local time. */
export function datetimeLocalValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')

  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

export function parseSnoozeLocalTime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const date = new Date(value)

  return Number.isFinite(date.getTime()) && datetimeLocalValue(date) === value ? date : null
}

/** Hour choices: the value stays HH, only the label follows the time format. */
export function snoozeHourOptions(format?: ClockFormat) {
  return Array.from({ length: 24 }, (_, hour) => ({
    value: String(hour).padStart(2, '0'),
    label: clockLabel(Date.UTC(2000, 0, 1, hour), { timeZone: 'UTC', minute: undefined }, format),
  }))
}

export const SNOOZE_MINUTES = Array.from({ length: 60 }, (_, minute) => {
  const value = String(minute).padStart(2, '0')

  return { value, label: value }
})
