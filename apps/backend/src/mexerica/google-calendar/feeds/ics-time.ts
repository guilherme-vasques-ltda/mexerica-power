// Times in an iCalendar file: dates, UTC and wall-clock times in a named zone, durations.

export const DAY = 86_400_000

export type Prop = { name: string; params: Record<string, string>; value: string }

/** An instant, and its wall-clock time in its own zone (held as if it were UTC). */
export type Time = { utc: number; allDay: boolean; tz: string | null; wall: number }

function validZone(tz: string | undefined): string | null {
  if (!tz) return null
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })

    return tz
  } catch {
    return null
  }
}

/** How far `tz` is ahead of UTC at the instant `utc`, in ms. */
function zoneOffset(utc: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utc))
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)

  return (
    Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) -
    Math.floor(utc / 1000) * 1000
  )
}

/** A wall-clock time in `tz` (held as if it were UTC) as the real instant. */
export function wallToUtc(wall: number, tz: string | null): number {
  if (!tz) return wall
  const first = wall - zoneOffset(wall, tz)
  const second = wall - zoneOffset(first, tz)

  return second
}

export function parseTime(prop: Prop): Time | null {
  const value = prop.value.trim()
  const date = /^(\d{4})(\d{2})(\d{2})$/u.exec(value)

  if (date || prop.params.VALUE === 'DATE') {
    if (!date) return null
    const wall = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]))

    return { utc: wall, allDay: true, tz: null, wall }
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/u.exec(value)

  if (!m) return null
  const wall = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  )
  const tz = m[7] ? null : validZone(prop.params.TZID)

  return { utc: m[7] ? wall : wallToUtc(wall, tz), allDay: false, tz, wall }
}

const UNIT_MS: Record<string, number> = {
  W: 7 * DAY,
  D: DAY,
  H: 3_600_000,
  M: 60_000,
  S: 1000,
}

/** An iCalendar duration such as P1D or PT1H30M, in ms. */
export function parseDuration(value: string): number | null {
  const trimmed = value.trim()

  if (!/^[+-]?P[\dWDTHMS]+$/u.test(trimmed)) return null
  let ms = 0
  let digits = ''

  for (const ch of trimmed) {
    if (ch >= '0' && ch <= '9') digits += ch
    else if (ch in UNIT_MS && digits) {
      ms += Number(digits) * UNIT_MS[ch]!
      digits = ''
    }
  }

  return trimmed.startsWith('-') ? -ms : ms
}
