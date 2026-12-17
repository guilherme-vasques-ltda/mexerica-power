import { createHash } from 'node:crypto'

export type Repeat = {
  every: 'day' | 'week' | 'month'
  interval: number
  until?: string
  day?: number
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

/** The next civil day of a series, keeping the month anchor (31 → 30 → 31). */
export function nextDay(date: string, repeat: Repeat): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]

  if (repeat.every !== 'month') {
    const step = repeat.every === 'week' ? 7 : 1
    const next = new Date(Date.UTC(year, month - 1, day + step * repeat.interval))

    return next.toISOString().slice(0, 10)
  }
  const index = month - 1 + repeat.interval
  const nextYear = year + Math.floor(index / 12)
  const nextMonth = ((index % 12) + 12) % 12
  const anchor = repeat.day ?? day
  const nextDate = Math.min(anchor, daysIn(nextYear, nextMonth))

  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth + 1).padStart(2, '0')}-${String(nextDate).padStart(2, '0')}`
}

/** A stable id for one finished occurrence of a series, in UUID shape. */
export function occurrenceId(seriesId: string, date: string): string {
  const hex = createHash('sha256').update(`${seriesId}:${date}`).digest('hex')
  const variant = ((parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16)

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
