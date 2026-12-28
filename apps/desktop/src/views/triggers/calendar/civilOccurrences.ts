import { parseV4Fields, uniqueNumbers } from './cron-v4-fields.ts'
import { matchesV4Day, unreadableLastWeekday } from './cron-v4.ts'

import type { V4Fields } from './cron-v4-fields.ts'
import type { V4Day } from './cron-v4.ts'

const DAY_MS = 86_400_000

/** One per time zone in use: making a formatter costs far more than reading a clock with it. */
const clocks = new Map<string, Intl.DateTimeFormat>()

function clockOf(timeZone: string): Intl.DateTimeFormat {
  let clock = clocks.get(timeZone)

  if (!clock) {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    clocks.set(timeZone, clock)
  }

  return clock
}

/** How far the zone's clock is ahead of UTC at an instant, in ms. */
function offsetAt(timeZone: string, instant: number): number {
  if (timeZone === 'UTC') return 0
  const part: Record<string, number> = {}

  for (const { type, value } of clockOf(timeZone).formatToParts(instant)) part[type] = Number(value)

  return (
    Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) -
    Math.floor(instant / 1000) * 1000
  )
}

/** The civil day that starts at `wall`, its midnight read as if it were UTC. */
function civilDay(wall: number): V4Day {
  const date = new Date(wall)
  const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  const daysLeft = (monthEnd - wall) / DAY_MS

  return {
    getDate: () => date.getUTCDate(),
    getDay: () => date.getUTCDay(),
    getMonth: () => date.getUTCMonth(),
    isLastDayOfMonth: () => daysLeft === 0,
    isLastWeekdayOfMonth: () => daysLeft < 7,
  }
}

/** The times of day the schedule fires at on the civil day that starts at `wall`, in ms. */
function timesOfDay(fields: V4Fields): (wall: number) => number[] {
  const months = uniqueNumbers(fields.month)
  const [hours, minutes, seconds] = [fields.hour, fields.minute, fields.second].map(uniqueNumbers)
  const times = hours.flatMap((hour) =>
    minutes.flatMap((minute) =>
      seconds.map((second) => ((hour * 60 + minute) * 60 + second) * 1000),
    ),
  )

  return (wall) => {
    const day = civilDay(wall)

    return months.includes(day.getMonth() + 1) && matchesV4Day(fields, day) ? times : []
  }
}

/**
 * The first `limit` fires in [start, end), found a civil day at a time: a day the schedule picks
 * fires at each of its hours, minutes and seconds. Stepping through them with cron-parser does the
 * zone's date math at every fire, which is slow. A day on which the zone's clock changes still goes
 * to `stepThrough`, since which fires it skips or repeats is the parser's rule; a change at midnight
 * takes both days in one go, as the parser must see it happen. Throws where the expression does not
 * parse or `Intl` does not know the zone.
 */
export function civilOccurrences(
  expression: string,
  timeZone: string,
  { start, end, limit }: { start: Date; end: Date; limit: number },
  stepThrough: (start: Date, end: Date) => Date[],
): Date[] {
  const fields = parseV4Fields(expression)

  if (unreadableLastWeekday(fields.dayOfWeek) !== undefined) return []
  const timesOn = timesOfDay(fields)
  const found: Date[] = []
  const to = end.getTime()
  let from = start.getTime()
  let offset = offsetAt(timeZone, from)
  let wall = Math.floor((from + offset) / DAY_MS) * DAY_MS
  let dayBefore = from
  let changing: { from: number; stepFrom: number } | undefined
  const stepThroughChange = () => {
    if (!changing) return
    const first = new Date(changing.from)
    const stepped = stepThrough(new Date(changing.stepFrom), new Date(Math.min(from, to)))

    found.push(...stepped.filter((fire) => fire >= first))
    changing = undefined
  }

  while (from < to && found.length < limit) {
    const nextOffset = offsetAt(timeZone, wall + DAY_MS - offset)

    // The instant before midnight counts too, for a range that starts at a repeated midnight.
    if (nextOffset !== offset || offsetAt(timeZone, wall - offset - 1) !== offset) {
      // A clock may also go back to midnight. Which of the two the parser takes for the day's start
      // depends on the day before, so it steps from there.
      changing ??= { from, stepFrom: nextOffset < offset ? dayBefore : from }
    } else {
      stepThroughChange()
      for (const time of timesOn(wall)) {
        const at = wall + time - offset

        if (at >= from && at < to) found.push(new Date(at))
      }
      dayBefore = from
    }
    wall += DAY_MS
    from = wall - nextOffset
    // Right before a change at midnight, the next day still starts on the old offset.
    if (nextOffset !== offset) offset = offsetAt(timeZone, from)
  }
  stepThroughChange()

  return found.slice(0, limit)
}
