// A change to a Google event that is still being saved, or that was not confirmed: what the screen
// may show for it next to a reading of the calendar. No timers and no calls here.
import { otherGuests } from './googleEventForm.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'

export type SavePhase = 'saving' | 'saved' | 'refused' | 'checking' | 'unconfirmed' | 'changed'

export type SaveEntry = {
  op: number
  phase: SavePhase
  /** The event the change was made over, with its version. */
  original: GoogleCalendarEvent
  input: GoogleCalendarEventInput
  /** Google's event as last answered or read, when there is something newer than the original. */
  server?: GoogleCalendarEvent
  /** The moment the entry reached this phase: a reading that started later knows more. */
  since: number
}

export type SaveMarkOf = {
  phase: Exclude<SavePhase, 'saved'>
  /** Which of the two times this copy shows. */
  side: 'asked' | 'google'
  asked: GoogleCalendarEvent
  google: GoogleCalendarEvent
  /** The change and the event it was made over, for the card to say everything asked. */
  original: GoogleCalendarEvent
  input: GoogleCalendarEventInput
}

export type ShownEvent = GoogleCalendarEvent & { save?: SaveMarkOf }

export type CalendarReading = {
  events: readonly GoogleCalendarEvent[]
  /** `read` is the read this calendar's events came from, which may be older than the answer. */
  sources: readonly { kind: string; id: string; read?: { at: number; complete: boolean } }[]
}

let moments = 0

/** Orders the start of a reading against the answer of a change, on this computer only. */
export const nextMoment = () => ++moments

export const saveKey = (event: Pick<GoogleCalendarEvent, 'id' | 'accountId' | 'calendarId'>) =>
  [event.accountId, event.calendarId, event.id].join('\n')

/** The event as the person asked for it. */
export function askedEvent(
  original: GoogleCalendarEvent,
  input: GoogleCalendarEventInput,
): GoogleCalendarEvent {
  const { title, start, end, allDay, location, attendees } = input
  const guests = attendees && [
    ...original.attendees.filter((guest) => guest.self),
    ...attendees.map(
      (email) =>
        original.attendees.find((guest) => guest.email.toLowerCase() === email) ?? {
          email,
          self: false,
          organizer: false,
          responseStatus: 'needsAction',
        },
    ),
  ]

  return {
    ...original,
    ...(title !== undefined && { title }),
    ...(start !== undefined && { start }),
    ...(end !== undefined && { end }),
    ...(allDay !== undefined && { allDay }),
    ...(location !== undefined && { location: location || null }),
    ...(guests && { attendees: guests }),
  }
}

const sameInstant = (a: string, b: string, allDay: boolean) =>
  allDay ? a === b : Date.parse(a) === Date.parse(b)

export const sameTimes = (a: GoogleCalendarEvent, b: GoogleCalendarEvent) =>
  a.allDay === b.allDay &&
  sameInstant(a.start, b.start, a.allDay) &&
  sameInstant(a.end, b.end, a.allDay)

/** Title, times, place and guests (addresses only): an answer to an invitation changes none. */
export function sameEvent(a: GoogleCalendarEvent, b: GoogleCalendarEvent) {
  const guests = (event: GoogleCalendarEvent) =>
    otherGuests(event)
      .sort((x, y) => x.localeCompare(y))
      .join()

  return (
    a.title === b.title &&
    sameTimes(a, b) &&
    (a.location ?? '') === (b.location ?? '') &&
    guests(a) === guests(b)
  )
}

/**
 * The change as it applies to the event as it is now: guests others added stay, with the ones the
 * person added and without the ones they removed.
 */
export function inputOver(
  original: GoogleCalendarEvent,
  input: GoogleCalendarEventInput,
  current: GoogleCalendarEvent,
): GoogleCalendarEventInput {
  if (!input.attendees) return input
  const before = otherGuests(original)
  const wanted = input.attendees
  const kept = otherGuests(current).filter(
    (email) => !before.includes(email) || wanted.includes(email),
  )
  const added = wanted.filter((email) => !before.includes(email))

  return { ...input, attendees: [...new Set([...kept, ...added])] }
}

/**
 * What a reading of the event says about the change. The description is never read back, so a
 * change of only the description is never read as saved.
 */
export function judge(
  { original, input }: Pick<SaveEntry, 'original' | 'input'>,
  found: GoogleCalendarEvent | undefined,
): 'saved' | 'original' | 'changed' | 'unknown' {
  if (!found) return 'unknown'

  if (sameEvent(askedEvent(original, input), original)) {
    if (!sameEvent(found, original)) return 'changed'

    return found.version && found.version === original.version ? 'original' : 'unknown'
  }
  if (sameEvent(askedEvent(found, inputOver(original, input, found)), found)) return 'saved'

  return sameEvent(found, original) ? 'original' : 'changed'
}

export const sourceRead = (reading: CalendarReading, accountId: string | undefined) =>
  reading.sources.find(({ kind, id }) => kind === 'google' && id === accountId)?.read

/**
 * The event in a fresh answer of the server; null when the whole calendar was read without it, and
 * undefined when the answer cannot tell.
 */
export function foundIn(reading: GoogleCalendarEvents, event: GoogleCalendarEvent) {
  const source = reading.sources.find(({ kind, id }) => kind === 'google' && id === event.accountId)

  // A reason says nothing was read, even on a source the server calls partial.
  if (!source || source.status === 'unavailable' || source.reason) return undefined
  const found = reading.events.find((item) => saveKey(item) === saveKey(event))

  return found ?? (source.status === 'complete' ? null : undefined)
}

/** The copies the grid shows for one change, given what this reading says of the event. */
function copies(entry: SaveEntry, reading: CalendarReading): ShownEvent[] | null {
  const read = reading.events.find((event) => saveKey(event) === saveKey(entry.original))
  const source = sourceRead(reading, entry.original.accountId)
  const newer = source !== undefined && source.at > entry.since

  if (entry.phase === 'saved') {
    // A later reading of this calendar wins; a partial one without the event says nothing of it.
    if (newer && (read || source.complete)) return null

    return [entry.server ?? askedEvent(entry.original, entry.input)]
  }
  const asked = askedEvent(entry.original, entry.input)
  const google = (newer && read) || entry.server || entry.original
  const { phase, original, input } = entry
  const mark = (side: SaveMarkOf['side']): ShownEvent => ({
    ...(side === 'asked' ? asked : google),
    save: { phase, side, asked, google, original, input },
  })

  if (phase === 'saving') return [mark('asked')]
  if (phase === 'refused' || phase === 'changed') return [mark('google')]

  return sameTimes(asked, google) ? [mark('asked')] : [mark('google'), mark('asked')]
}

/** A reading with the changes of this session on top of it. */
export function withSaves(
  reading: CalendarReading,
  entries: ReadonlyMap<string, SaveEntry>,
): ShownEvent[] {
  const replaced = new Map<string, ShownEvent[]>()

  for (const [key, entry] of entries) {
    const shown = copies(entry, reading)

    if (shown) replaced.set(key, shown)
  }
  if (!replaced.size) return [...reading.events]

  return [
    ...reading.events.filter((event) => !replaced.has(saveKey(event))),
    ...[...replaced.values()].flat(),
  ].sort((a, b) => a.start.localeCompare(b.start))
}
