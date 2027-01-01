// What the change store needs from outside it: the server, the clock and what it tells the person.
import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'

export type SaveFailure = {
  code?: string
  refused: boolean
  /** The event as it is now, from a server that sends it with a conflict. */
  event?: GoogleCalendarEvent
}

export type SaveDeps = {
  write: (
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ) => Promise<GoogleCalendarEvent>
  read: (teamId: string, from: string, to: string) => Promise<GoogleCalendarEvents>
  failure: (error: unknown) => SaveFailure
  /** Runs `work` after `ms` and returns how to call it off. */
  later: (work: () => void, ms: number) => () => void
  saved: () => void
  refused: (error: unknown) => void
  unread: () => void
  /** The event is no longer where it could be saved: deleted or moved to another day. */
  gone: () => void
  /** A change left as changed elsewhere or not confirmed, maybe out of sight. */
  attention: (phase: 'changed' | 'unconfirmed', event: GoogleCalendarEvent) => void
  /** The write is over, whatever came of it: the calendar is worth reading again. */
  settled: (teamId: string) => void
}

export type SaveScope = { teamId: string; userId: string }
