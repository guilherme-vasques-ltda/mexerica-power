/**
 * The only event a call may confirm: a title of one short line, and either one whole day or a start
 * and an end on the same day, in the future, at most a few hours apart, with the zone said and the
 * times as that zone has them, once. No place, no notes, no guests, no repetition, nothing else: anything
 * more is for the app. Where it goes is never read from here; the server finds that itself.
 */

export const EVENT_TITLE_MAX = 60
export const EVENT_HOURS_MAX = 8

export type SimpleEvent = {
  title: string
  start: string
  end: string
  allDay: boolean
  timeZone?: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/u
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:00(\.0{1,3})?)?(Z|[+-]\d{2}:\d{2})$/u
/** Sent by the tool's own form, and never used: the server resolves the calendar. */
const IGNORED = new Set(['accountId', 'calendarId'])
const FIELDS = new Set(['title', 'start', 'end', 'allDay', 'timeZone'])

/** The day and minute a moment is in a zone, as `YYYY-MM-DDTHH:MM`; null for a zone that is none. */
function wallTime(at: number, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(at)
    const of = (type: string) => parts.find((part) => part.type === type)?.value ?? ''

    return `${of('year')}-${of('month')}-${of('day')}T${of('hour')}:${of('minute')}`
  } catch {
    return null
  }
}

/** The clock changes a zone may make: by an hour nearly everywhere, by half or two in a few. */
const SHIFTS = [30, 60, 120].flatMap((minutes) => [minutes * 60_000, -minutes * 60_000])

/** Whether the day and time written are that moment in the zone, and no other moment there is. */
function oneMoment(at: number, written: string, timeZone: string) {
  const wall = wallTime(at, timeZone)

  return (
    wall !== null &&
    wall === written.slice(0, 16) &&
    SHIFTS.every((shift) => wallTime(at + shift, timeZone) !== wall)
  )
}

export function simpleEvent(args: unknown, now: Date): SimpleEvent | null {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null
  const given = Object.entries(args).filter(([key]) => !IGNORED.has(key))

  if (given.some(([key]) => !FIELDS.has(key))) return null
  const { title, start, end, allDay, timeZone } = Object.fromEntries(given) as Record<
    string,
    unknown
  >

  if (typeof title !== 'string' || typeof start !== 'string' || typeof end !== 'string') return null
  if (allDay !== undefined && typeof allDay !== 'boolean') return null
  const name = title.trim()

  // One line that can be said whole, with nothing that could close the quotes it is read in.
  if (!name || name.length > EVENT_TITLE_MAX || /[\p{Cc}\p{Cf}"“”]/u.test(name)) return null
  if (DAY.test(start) && DAY.test(end) && allDay !== false) {
    const from = Date.parse(`${start}T00:00:00Z`)
    const to = Date.parse(`${end}T00:00:00Z`)

    // One whole day: the end is the day after, and that day is not over anywhere yet.
    if (!Number.isFinite(from) || to - from !== 86_400_000) return null
    if (timeZone !== undefined || to + 12 * 3_600_000 <= now.getTime()) return null

    return { title: name, start, end, allDay: true }
  }
  if (!TIME.test(start) || !TIME.test(end) || allDay === true) return null
  if (typeof timeZone !== 'string' || !timeZone) return null
  const from = Date.parse(start)
  const to = Date.parse(end)

  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  if (from <= now.getTime() || to <= from || to - from > EVENT_HOURS_MAX * 3_600_000) return null
  // The times are the zone's own: an offset the zone does not have then, or an hour it skips, is
  // refused; so is an hour the zone has twice that day, which read aloud would be either of them.
  if (!oneMoment(from, start, timeZone) || !oneMoment(to, end, timeZone)) return null
  if (start.slice(0, 10) !== end.slice(0, 10)) return null

  return { title: name, start, end, allDay: false, timeZone }
}

/**
 * What the call reads, written here from what was checked above and the calendar the server found.
 * The zone is always said with the times: the same day and hours in two zones are two moments, and
 * the server does not know which zone the person is in. One that does not fit the sentence is for
 * the app (event-by-voice.ts).
 */
export const eventReading = (event: SimpleEvent, calendar: string) =>
  event.allDay
    ? `add "${event.title}" on ${event.start}, all day, to calendar ${calendar}`
    : `add "${event.title}" on ${event.start.slice(0, 10)} ${event.start.slice(11, 16)}-${event.end.slice(11, 16)} ${event.timeZone ?? ''} time to calendar ${calendar}`
