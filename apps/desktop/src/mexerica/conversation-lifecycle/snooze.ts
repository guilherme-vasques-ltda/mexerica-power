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

/** Quarter-hour choices: the value stays HH:MM, only the label follows the time format. */
export function snoozeTimeOptions(format?: ClockFormat) {
  return Array.from({ length: 96 }, (_, slot) => {
    const at = Date.UTC(2000, 0, 1, Math.floor(slot / 4), (slot % 4) * 15)

    return {
      value: new Date(at).toISOString().slice(11, 16),
      label: clockLabel(at, { timeZone: 'UTC' }, format),
    }
  })
}
