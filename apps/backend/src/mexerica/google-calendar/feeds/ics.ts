// A small iCalendar (RFC 5545) reader for calendars shared by link: events, their times in any
// time zone, simple repeat rules, removed and moved occurrences. Read only; anything it does not
// understand is skipped, never guessed.

import { untilOf, wallStarts } from './ics-rule'
import { DAY, parseDuration, parseTime, wallToUtc } from './ics-time'

import type { Prop, Time } from './ics-time'

export type IcsEvent = {
  uid: string
  title: string
  location: string | null
  start: string
  end: string
  allDay: boolean
  recurring: boolean
}

type RawEvent = {
  uid: string
  summary: string
  location: string | null
  start: Time
  end: Time | null
  duration: number | null
  rrule: Record<string, string> | null
  exdates: number[]
  recurrenceId: number | null
  cancelled: boolean
}

const MAX_EVENTS = 5000

function unfold(text: string): string[] {
  return text
    .replace(/\r\n|\r/gu, '\n')
    .replace(/\n[ \t]/gu, '')
    .split('\n')
}

function parseLine(line: string): Prop | null {
  let quoted = false
  let colon = -1

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]

    if (ch === '"') quoted = !quoted
    else if (ch === ':' && !quoted) {
      colon = i
      break
    }
  }
  if (colon < 1) return null
  const [name, ...rest] = line.slice(0, colon).split(';')
  const params: Record<string, string> = {}

  for (const param of rest) {
    const eq = param.indexOf('=')

    if (eq > 0)
      params[param.slice(0, eq).toUpperCase()] = param.slice(eq + 1).replace(/^"|"$/gu, '')
  }

  return { name: name!.toUpperCase(), params, value: line.slice(colon + 1) }
}

const unescape = (value: string) =>
  value.replace(/\\([\\;,nN])/gu, (_m, ch: string) => (ch === 'n' || ch === 'N' ? '\n' : ch))

function parseRule(value: string): Record<string, string> | null {
  const rule: Record<string, string> = {}

  for (const part of value.split(';')) {
    const eq = part.indexOf('=')

    if (eq > 0) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).toUpperCase()
  }

  return ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.FREQ ?? '') ? rule : null
}

function readEvents(text: string): RawEvent[] {
  const events: RawEvent[] = []
  let current: Prop[] | null = null
  let depth = 0

  for (const line of unfold(text)) {
    const upper = line.toUpperCase()

    if (upper === 'BEGIN:VEVENT') {
      current = []
      depth = 0
      continue
    }
    if (!current) continue
    if (upper.startsWith('BEGIN:')) depth++
    else if (upper.startsWith('END:') && upper !== 'END:VEVENT') depth--
    else if (upper === 'END:VEVENT') {
      const event = toEvent(current)

      if (event) events.push(event)
      current = null
      if (events.length >= MAX_EVENTS) break
      continue
    }
    if (depth === 0) {
      const prop = parseLine(line)

      if (prop) current.push(prop)
    }
  }

  return events
}

function toEvent(props: Prop[]): RawEvent | null {
  const one = (name: string) => props.find((prop) => prop.name === name)
  const startProp = one('DTSTART')
  const start = startProp ? parseTime(startProp) : null

  if (!start) return null
  const endProp = one('DTEND')
  const durationProp = one('DURATION')
  const ruleProp = one('RRULE')
  const recurrenceProp = one('RECURRENCE-ID')
  const exdates = props
    .filter((prop) => prop.name === 'EXDATE')
    .flatMap((prop) =>
      prop.value.split(',').flatMap((value) => {
        const time = parseTime({ ...prop, value })

        return time ? [time.utc] : []
      }),
    )

  return {
    uid: unescape(one('UID')?.value ?? ''),
    summary: unescape(one('SUMMARY')?.value ?? ''),
    location: one('LOCATION') ? unescape(one('LOCATION')!.value) : null,
    start,
    end: endProp ? parseTime(endProp) : null,
    duration: durationProp ? parseDuration(durationProp.value) : null,
    rrule: ruleProp ? parseRule(ruleProp.value) : null,
    exdates,
    recurrenceId: recurrenceProp ? (parseTime(recurrenceProp)?.utc ?? null) : null,
    cancelled: (one('STATUS')?.value ?? '').toUpperCase() === 'CANCELLED',
  }
}

const instant = (utc: number) => new Date(utc).toISOString()
const civilDate = (utc: number) => instant(utc).slice(0, 10)

/**
 * The occurrences that overlap the window, at most `limit`, in start order. `truncated` when
 * more were there.
 */
export function eventsInWindow(
  text: string,
  window: { from: number; to: number },
  limit = 1000,
): { events: IcsEvent[]; truncated: boolean } {
  const raw = readEvents(text)
  const overrides = new Map<string, RawEvent>()

  for (const event of raw) {
    if (event.recurrenceId !== null)
      overrides.set(`${event.uid}|${String(event.recurrenceId)}`, event)
  }
  const out: IcsEvent[] = []
  let truncated = false
  const push = (event: RawEvent, startUtc: number, recurring: boolean) => {
    const length =
      event.end !== null
        ? event.end.utc - event.start.utc
        : (event.duration ?? (event.start.allDay ? DAY : 0))
    const endUtc = startUtc + Math.max(0, length)

    if (event.cancelled) return
    if (endUtc <= window.from && !(endUtc === startUtc && startUtc >= window.from)) return
    if (startUtc >= window.to) return
    if (out.length >= limit) {
      truncated = true

      return
    }
    out.push({
      uid: event.uid,
      title: event.summary,
      location: event.location,
      start: event.start.allDay ? civilDate(startUtc) : instant(startUtc),
      end: event.start.allDay ? civilDate(endUtc) : instant(endUtc),
      allDay: event.start.allDay,
      recurring,
    })
  }

  for (const event of raw) {
    if (event.recurrenceId !== null) {
      push(event, event.start.utc, true)
      continue
    }
    if (!event.rrule) {
      push(event, event.start.utc, false)
      continue
    }
    const until = untilOf(event.rrule)
    const count = event.rrule.COUNT ? Number(event.rrule.COUNT) : null
    const excluded = new Set(event.exdates)
    // Wall time runs ahead of UTC by at most 14 hours.
    const limitWall = window.to + 14 * 3_600_000
    let seen = 0

    for (const wall of wallStarts(event, limitWall)) {
      const utc = event.start.allDay ? wall : wallToUtc(wall, event.start.tz)

      if (until !== null && utc > until) break
      seen++
      if (count !== null && seen > count) break
      if (excluded.has(utc) || overrides.has(`${event.uid}|${String(utc)}`)) continue
      push(event, utc, true)
      if (truncated) break
    }
  }
  out.sort((a, b) => a.start.localeCompare(b.start))

  return { events: out, truncated }
}

/** Whether the text is an iCalendar file at all. */
export const looksLikeCalendar = (text: string) =>
  /^\uFEFF?BEGIN:VCALENDAR/iu.test(text.trimStart())
