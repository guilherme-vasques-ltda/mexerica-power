// What the event editor holds and what it sends to Google. Guests are only ever the person's own
// choice here: the list sent is every other guest the event should have.
import { t } from '../../i18n/index.ts'

import { googleSpan } from './calendarGoogle.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
} from '../../../shared/mexerica/google-calendar.ts'

export type GoogleEventForm = {
  title: string
  allDay: boolean
  /** YYYY-MM-DD, local. */
  startDate: string
  /** HH:MM, local; unused on an all-day event. */
  startTime: string
  /** YYYY-MM-DD, local and inclusive. */
  endDate: string
  endTime: string
  location: string
  /** Not shown by the server: empty means "leave it as it is" on an event already saved. */
  description: string
  guests: string[]
}

const pad = (value: number) => String(value).padStart(2, '0')

const dateText = (date: Date) =>
  `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const timeText = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`

const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** The local instant written with its offset, as the server accepts it. */
export function withOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset()
  const sign = minutes >= 0 ? '+' : '-'
  const abs = Math.abs(minutes)

  return `${dateText(date)}T${timeText(date)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** The other guests of an event: everyone but the person themself. */
export const otherGuests = (event: Pick<GoogleCalendarEvent, 'attendees'>) =>
  event.attendees
    .filter((attendee) => !attendee.self)
    .map((attendee) => attendee.email.toLowerCase())

/** The next full hour of the clock, on this day. */
export const nextHourOn = (day: Date, now = new Date()) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), now.getHours() + 1)

/** A new event on a day, from the next full hour, an hour long. */
export const blankForm = (day: Date, now = new Date()) => formFrom(nextHourOn(day, now))

/** A new event an hour long from this moment. */
export function formFrom(start: Date): GoogleEventForm {
  const end = new Date(start.getTime() + 60 * 60 * 1000)

  return {
    title: '',
    allDay: false,
    startDate: dateText(start),
    startTime: timeText(start),
    endDate: dateText(end),
    endTime: timeText(end),
    location: '',
    description: '',
    guests: [],
  }
}

export function formOf(event: GoogleCalendarEvent): GoogleEventForm {
  const { start, end } = googleSpan(event)
  const last = event.allDay ? addDays(end, -1) : end

  return {
    title: event.title,
    allDay: event.allDay,
    startDate: dateText(start),
    startTime: timeText(start),
    endDate: dateText(last < start ? start : last),
    endTime: timeText(end),
    location: event.location ?? '',
    description: '',
    guests: otherGuests(event),
  }
}

/** One address: a name, one @ and a domain with a dot inside, no spaces. */
export function isEmail(value: string) {
  const at = value.indexOf('@')
  const domain = value.slice(at + 1)
  const dot = domain.lastIndexOf('.')

  return (
    value.length <= 254 &&
    at > 0 &&
    !domain.includes('@') &&
    !/\s/u.test(value) &&
    dot > 0 &&
    dot < domain.length - 1
  )
}

/** The guests typed in a line: each address once, lower case; null when one is not an address. */
export function parseGuests(line: string): string[] | null {
  const typed = line
    .split(/[\s,;]+/u)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)

  return typed.every(isEmail) ? [...new Set(typed)] : null
}

function local(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)

  return new Date(year, month - 1, day, hours, minutes)
}

/** Where the form starts and ends, as the server takes it; null when the end is not after the start. */
export function formWhen(
  form: GoogleEventForm,
): Pick<GoogleCalendarEventInput, 'start' | 'end' | 'allDay'> | null {
  if (!form.startDate || !form.endDate) return null
  if (form.allDay) {
    const end = addDays(local(form.endDate, '00:00'), 1)

    return end > local(form.startDate, '00:00')
      ? { start: form.startDate, end: dateText(end), allDay: true }
      : null
  }
  if (!form.startTime || !form.endTime) return null
  const start = local(form.startDate, form.startTime)
  const end = local(form.endDate, form.endTime)

  return end > start ? { start: withOffset(start), end: withOffset(end), allDay: false } : null
}

const sameGuests = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && b.every((email) => a.includes(email))

/**
 * What to send: everything for a new event, only what changed for a saved one. Null when the form
 * cannot be saved (no title, or an end before the start).
 */
export function formInput(
  form: GoogleEventForm,
  timeZone: string,
  saved?: GoogleCalendarEvent,
): GoogleCalendarEventInput | null {
  const title = form.title.trim()
  const when = formWhen(form)

  if (!title || !when) return null
  const before = saved && formOf(saved)
  const input: GoogleCalendarEventInput = {}

  if (!before || title !== before.title) input.title = title
  const moved =
    !before ||
    (['allDay', 'startDate', 'startTime', 'endDate', 'endTime'] as const).some(
      (key) => form[key] !== before[key],
    )

  if (moved) Object.assign(input, when, when.allDay ? {} : { timeZone })
  if (!before || form.location.trim() !== before.location) input.location = form.location.trim()
  if (form.description.trim()) input.description = form.description.trim()
  if (!before ? form.guests.length > 0 : !sameGuests(form.guests, before.guests))
    input.attendees = form.guests

  return input
}

/** Whether Google e-mails the guests for this save or removal, so the person is told first. */
export function warnsGuests(saved: GoogleCalendarEvent | undefined, guests?: readonly string[]) {
  return (saved !== undefined && otherGuests(saved).length > 0) || (guests?.length ?? 0) > 0
}

/** What the person reads before Google e-mails the guests. */
export const guestsNotice = () => t('Google will notify the guests.')

/** Only the person's own Google event, one Google lets them change, opens the editor. */
export const canChange = (event: Pick<GoogleCalendarEvent, 'source' | 'canEdit'>) =>
  event.source === 'google' && event.canEdit
