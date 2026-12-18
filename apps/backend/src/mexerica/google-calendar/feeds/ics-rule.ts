// Repeat rules (RRULE) of an iCalendar event: daily, weekly, monthly and yearly, with intervals
// and the usual BYDAY and BYMONTHDAY forms.
import { DAY, parseTime } from './ics-time'

import type { Time } from './ics-time'

const MAX_STEPS = 5000
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export type Repeating = { start: Time; rrule: Record<string, string> | null }

export function untilOf(rule: Record<string, string>): number | null {
  if (!rule.UNTIL) return null
  const time = parseTime({ name: 'UNTIL', params: {}, value: rule.UNTIL })

  return time ? time.utc : null
}

type Ordinal = { day: number; nth: number }

function byDays(rule: Record<string, string>): Ordinal[] {
  return (rule.BYDAY ?? '')
    .split(',')
    .filter(Boolean)
    .flatMap((part) => {
      const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/u.exec(part)

      return m ? [{ day: WEEKDAYS.indexOf(m[2]!), nth: m[1] ? Number(m[1]) : 0 }] : []
    })
}

const ymd = (wall: number) => {
  const d = new Date(wall)

  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }
}

/** The wall-clock starts of a repeating event, in order, up to `limitWall`. */
export function* wallStarts(event: Repeating, limitWall: number): Generator<number> {
  const rule = event.rrule!
  const interval = Math.max(1, Number(rule.INTERVAL ?? 1) || 1)
  const base = event.start.wall
  const timeOfDay = base - Date.UTC(ymd(base).y, ymd(base).m, ymd(base).d)
  const days = byDays(rule)
  const monthDays = (rule.BYMONTHDAY ?? '').split(',').filter(Boolean).map(Number)

  for (let step = 0; step < MAX_STEPS; step++) {
    let candidates: number[]

    if (rule.FREQ === 'DAILY') candidates = [base + step * interval * DAY]
    else if (rule.FREQ === 'WEEKLY') {
      const dow = new Date(base).getUTCDay()
      const monday = base - ((dow + 6) % 7) * DAY + step * interval * 7 * DAY
      const wanted = days.length ? days.map((d) => d.day) : [dow]

      candidates = wanted.map((day) => monday + ((day + 6) % 7) * DAY).sort((a, b) => a - b)
    } else {
      const { y, m, d } = ymd(base)
      const monthIndex = rule.FREQ === 'MONTHLY' ? m + step * interval : m
      const year = rule.FREQ === 'YEARLY' ? y + step * interval : y
      const first = Date.UTC(year, monthIndex, 1)
      const length = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
      const dates: number[] = []

      if (rule.FREQ === 'MONTHLY' && days.length) {
        for (const { day, nth } of days) {
          const matching = Array.from({ length }, (_v, i) => first + i * DAY).filter(
            (date) => new Date(date).getUTCDay() === day,
          )

          if (nth === 0) dates.push(...matching)
          else {
            const pick = nth > 0 ? matching[nth - 1] : matching[matching.length + nth]

            if (pick !== undefined) dates.push(pick)
          }
        }
      } else if (rule.FREQ === 'MONTHLY' && monthDays.length) {
        for (const md of monthDays) {
          const day = md > 0 ? md : length + md + 1

          if (day >= 1 && day <= length) dates.push(first + (day - 1) * DAY)
        }
      } else if (d <= length) {
        dates.push(first + (d - 1) * DAY)
      }
      dates.sort((a, b) => a - b)
      candidates = dates.map((date) => date + timeOfDay)
    }
    for (const candidate of candidates) {
      if (candidate < base) continue
      if (candidate > limitWall) return
      yield candidate
    }
  }
}
