import type { NamedDate, Routine, RoutineUnit } from './contract'

const pad = (value: number) => String(value).padStart(2, '0')
const leap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

export const formatDay = (year: number, month: number, day: number) =>
  `${String(year)}-${pad(month)}-${pad(day)}`

export function parseDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)

  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]

  return month >= 1 && month <= 12 && day >= 1 && day <= lastDay(year, month)
    ? { year, month, day }
    : null
}

/** The civil day of an instant in a time zone, as YYYY-MM-DD. */
export function civilToday(now = new Date(), zone?: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''

  return `${part('year')}-${part('month')}-${part('day')}`
}

/** Whether a day exists: 31 April never does, and 29 February only in a leap year (or no year). */
export function validDate({ month, day, year }: Pick<NamedDate, 'month' | 'day' | 'year'>) {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1)
    return false
  if (year !== null && (!Number.isInteger(year) || year < 1000 || year > 9999)) return false

  return day <= (month === 2 ? (year === null || leap(year) ? 29 : 28) : lastDay(2001, month))
}

/** The next time a named date comes round, today included. 29 February falls on the 28th otherwise. */
export function nextDate(date: NamedDate, today: string) {
  const now = parseDay(today)

  if (!now) return null
  const on = (year: number) =>
    formatDay(year, date.month, Math.min(date.day, lastDay(year, date.month)))

  if (date.year !== null && date.year >= now.year) {
    const first = formatDay(date.year, date.month, date.day)

    if (first >= today) return { date: first, turns: null }
  }
  const year = on(now.year) >= today ? now.year : now.year + 1

  return { date: on(year), turns: date.year === null ? null : year - date.year }
}

function addMonths(start: { year: number; month: number; day: number }, months: number) {
  const index = start.year * 12 + start.month - 1 + months
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1

  return formatDay(year, month, Math.min(start.day, lastDay(year, month)))
}

/** The k-th time of a series, counted from its start so short months do not shift later ones. */
export function occurrence(start: string, unit: RoutineUnit, every: number, k: number) {
  const first = parseDay(start)

  if (!first) return start
  if (unit === 'month' || unit === 'year')
    return addMonths(first, k * every * (unit === 'year' ? 12 : 1))
  const days = k * every * (unit === 'week' ? 7 : 1)

  return new Date(Date.UTC(first.year, first.month - 1, first.day + days))
    .toISOString()
    .slice(0, 10)
}

const dayNumber = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000

/** The next time a routine is due after it was last done; none while paused or half filled in. */
export function nextRoutine(routine: Routine, today: string) {
  const { start, unit, every, lastDone } = routine

  if (routine.paused || !parseDay(start) || every < 1) return null
  if (!lastDone || lastDone < start) return { date: start, overdue: start < today }
  const span =
    unit === 'week' ? 7 * every : unit === 'day' ? every : (unit === 'year' ? 366 : 31) * every
  let k = Math.max(0, Math.floor((dayNumber(lastDone) - dayNumber(start)) / span) - 1)

  while (occurrence(start, unit, every, k) <= lastDone) k += 1
  const date = occurrence(start, unit, every, k)

  return { date, overdue: date < today }
}

export function normalized(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase()
}
