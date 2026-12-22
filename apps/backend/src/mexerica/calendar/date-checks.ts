// What is checked about a proposed date before the person confirms it (MEP-461): plain rules on
// the dates and on the few time windows people name, in Portuguese and English. A warning only
// asks them to look; nothing is changed or refused.
export type DateWarning = 'in_past' | 'end_before_start' | 'outside_requested_window' | 'far_future'

export type ProposedDate = {
  /** ISO 8601 with its offset: the offset says whose day it is. */
  start?: unknown
  end?: unknown
  allDay?: unknown
  now: Date
  /** The person's own message, when known. */
  asked?: string
}

const DAY = 86_400_000
const PAST_TOLERANCE = 60_000
const ISO = /^\d{4}-\d{2}-\d{2}T.*?(Z|[+-]\d{2}:?\d{2})$/u

type Instant = { at: number; day: number }

/** The instant and the calendar day it falls on in its own offset, counted from 1970. */
function read(value: unknown): Instant | null {
  if (typeof value !== 'string') return null
  const zone = ISO.exec(value)?.[1]
  const at = Date.parse(value)

  if (!zone || Number.isNaN(at)) return null

  return { at, day: Math.floor((at + offsetOf(zone)) / DAY) }
}

function offsetOf(zone: string): number {
  if (zone === 'Z') return 0
  const digits = zone.slice(1).replace(':', '')
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2))

  return (zone.startsWith('-') ? -minutes : minutes) * 60_000
}

type Window = 'today' | 'tomorrow' | 'this_week' | 'next_week' | 'this_month'

const WINDOWS: Record<Window, RegExp> = {
  today: /\b(hoje|today)\b/u,
  tomorrow: /(?<!depois de |after )\b(amanha|tomorrow)\b/u,
  this_week: /\b(nesta|esta|essa|nessa) semana\b|\bthis week\b/u,
  next_week: /\b(proxima semana|semana que vem|next week)\b/u,
  this_month: /\b(neste|este|esse|nesse) mes\b|\bthis month\b/u,
}

/** The one window the message names; none when it names several, such as "from today to tomorrow". */
function askedWindow(asked: string): Window | null {
  const text = asked.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const named = (Object.keys(WINDOWS) as Window[]).filter((name) => WINDOWS[name].test(text))

  return named.length === 1 ? (named[0] ?? null) : null
}

const month = (day: number) => new Date(day * DAY).toISOString().slice(0, 7)
/** Weeks run Monday to Sunday; 1970-01-01 was a Thursday. */
const week = (day: number) => Math.floor((day + 3) / 7)

function inWindow(window: Window, day: number, today: number): boolean {
  switch (window) {
    case 'today':
      return day === today
    case 'tomorrow':
      return day === today + 1
    case 'this_week':
      return week(day) === week(today)
    case 'next_week':
      return week(day) === week(today) + 1
    case 'this_month':
      return month(day) === month(today)
  }
}

export function dateWarnings({ start, end, allDay, now, asked = '' }: ProposedDate): DateWarning[] {
  const first = read(start)
  const last = read(end)
  const warnings: DateWarning[] = []

  if (first && last && last.at <= first.at && allDay !== true) warnings.push('end_before_start')
  if (!first) return warnings
  // An all-day date starts at midnight: it is past only once its day is over.
  const grace = allDay === true ? DAY : PAST_TOLERANCE

  if (first.at < now.getTime() - grace) warnings.push('in_past')
  const window = askedWindow(asked)
  const zone = ISO.exec(start as string)?.[1] ?? 'Z'
  const today = Math.floor((now.getTime() + offsetOf(zone)) / DAY)

  if (window && !inWindow(window, first.day, today)) warnings.push('outside_requested_window')
  // More than a year ahead with no year written is usually the wrong year.
  if (first.at - now.getTime() > 366 * DAY && !/\b20\d{2}\b/u.test(asked))
    warnings.push('far_future')

  return warnings
}
