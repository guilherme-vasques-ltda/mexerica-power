// What a later read of the calendar says about a change the store is no longer working on.
import { googleSpan } from './calendarGoogle.ts'
import { askedEvent, judge, sameEvent, saveKey, sourceRead } from './savingState.ts'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar.ts'
import type { CalendarReading, SaveEntry } from './savingState.ts'

type Window = { from: string; to: string }

type Says =
  | { kind: 'gone' }
  | { kind: 'saved' | 'changed'; event: GoogleCalendarEvent }
  | { kind: 'seen'; change: Partial<SaveEntry> }

/** Whether a read of this window would bring the event at every time the grid shows for it. */
function covers(window: Window, { phase, original, input, server }: SaveEntry) {
  const google = server ?? original
  const shown = phase === 'unconfirmed' ? [google, askedEvent(original, input)] : [google]

  return shown.every((event) => {
    const start = googleSpan(event).start.getTime()

    return start >= Date.parse(window.from) && start < Date.parse(window.to)
  })
}

/** Null when this read is not newer than what the entry knows, or cannot tell. */
export function laterReading(
  entry: SaveEntry,
  reading: CalendarReading,
  window: Window | undefined,
): Says | null {
  const read = sourceRead(reading, entry.original.accountId)

  if (!read || read.at <= entry.since) return null
  const found = reading.events.find((event) => saveKey(event) === saveKey(entry.original))

  if (!found) {
    // Only a whole read over the times shown says the event is no longer there.
    const gone = window && read.complete && entry.phase !== 'saved' && covers(window, entry)

    return gone ? { kind: 'gone' } : null
  }
  const verdict = entry.phase === 'unconfirmed' ? judge(entry, found) : null

  if (verdict === 'saved' || verdict === 'changed') return { kind: verdict, event: found }
  // A list still showing what the person edited does not undo what the conflict brought.
  const behind =
    entry.phase === 'changed' &&
    entry.server &&
    (sameEvent(found, entry.server) ||
      (found.version === entry.original.version && sameEvent(found, entry.original)))

  return { kind: 'seen', change: { ...(!behind && { server: found }), since: read.at } }
}
