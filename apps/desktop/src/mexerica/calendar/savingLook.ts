// Where a change is looked for when its answer is missing: near the time asked, then the old one.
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
 * The event as Google has it now; null when both windows were read whole without it (deleted, or
 * moved to another day), and undefined when a read cannot tell.
 */
export async function lookFor(
  read: (from: string, to: string) => Promise<GoogleCalendarEvents>,
  { original, input }: Pick<SaveEntry, 'original' | 'input'>,
): Promise<GoogleCalendarEvent | null | undefined> {
  const windows = [askedEvent(original, input), original].map(around)
  let whole = true

  for (const [at, window] of windows.entries()) {
    if (at > 0 && window.from === windows[0].from) break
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
