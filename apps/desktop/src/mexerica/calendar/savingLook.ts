// Where a change is looked for when its answer is missing: near the time asked, the old one and
// the one the card shows.
import { googleSpan, googleWindow } from './calendarGoogle.ts'
import { askedEvent, foundIn } from './savingState.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'
import type { SaveEntry } from './savingState.ts'

function around(event: GoogleCalendarEvent) {
  const { start } = googleSpan(event)
  const day = (offset: number) =>
    new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)

  return googleWindow([day(-1), day(1)])!
}

/**
 * The event as Google has it now; null when every window was read whole without it (deleted, or
 * moved to another day), and undefined when a read cannot tell.
 */
export async function lookFor(
  read: (from: string, to: string) => Promise<GoogleCalendarEvents>,
  { original, input, server }: Pick<SaveEntry, 'original' | 'input' | 'server'>,
): Promise<GoogleCalendarEvent | null | undefined> {
  const shown = [askedEvent(original, input), original, ...(server ? [server] : [])]
  const windows = new Map(shown.map(around).map((window) => [window.from, window]))
  let whole = true

  for (const window of windows.values()) {
    try {
      const found = foundIn(await read(window.from, window.to), original)

      if (found) return found
      whole &&= found === null
    } catch {
      return undefined
    }
  }

  return whole ? null : undefined
}
