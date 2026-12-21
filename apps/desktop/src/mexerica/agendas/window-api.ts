import type {
  GoogleCalendarAccount,
  GoogleCalendarAccountChange,
  GoogleCalendarAgentReturn,
  GoogleCalendarCalendar,
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
  GoogleCalendarFeed,
  GoogleCalendarReturn,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar'

/** The Calendars calls on the window API; the Google sign-in itself runs in main. */
export type GoogleCalendarWindowApi = {
  mexericaGoogleCalendarList(teamId: string): Promise<GoogleCalendarState | null>
  mexericaGoogleCalendarStart(teamId: string): Promise<void>
  mexericaGoogleCalendarAgentStart(teamId: string, accountId: string): Promise<void>
  mexericaGoogleCalendarAgentDisconnect(
    teamId: string,
    accountId: string,
  ): Promise<{ revoked: boolean }>
  mexericaGoogleCalendarDisconnect(teamId: string, accountId: string): Promise<{ revoked: boolean }>
  mexericaGoogleCalendarUpdateAccount(
    teamId: string,
    accountId: string,
    change: GoogleCalendarAccountChange,
  ): Promise<GoogleCalendarAccount>
  mexericaGoogleCalendarCalendars(
    teamId: string,
    accountId: string,
  ): Promise<GoogleCalendarCalendar[]>
  mexericaGoogleCalendarEvents(
    teamId: string,
    from: string,
    to: string,
  ): Promise<GoogleCalendarEvents>
  mexericaGoogleCalendarCreateEvent(
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ): Promise<GoogleCalendarEvent>
  mexericaGoogleCalendarUpdateEvent(
    teamId: string,
    ref: GoogleCalendarEventRef,
    input: GoogleCalendarEventInput,
  ): Promise<GoogleCalendarEvent>
  mexericaGoogleCalendarDeleteEvent(teamId: string, ref: GoogleCalendarEventRef): Promise<void>
  mexericaGoogleCalendarAddFeed(
    teamId: string,
    feed: { name: string; url: string },
  ): Promise<GoogleCalendarFeed>
  mexericaGoogleCalendarRenameFeed(
    teamId: string,
    feedId: string,
    name: string,
  ): Promise<GoogleCalendarFeed>
  mexericaGoogleCalendarRemoveFeed(teamId: string, feedId: string): Promise<void>
  onGoogleCalendarDeepLink(cb: (payload: GoogleCalendarReturn) => void): () => void
  onGoogleCalendarAgentDeepLink?(cb: (payload: GoogleCalendarAgentReturn) => void): () => void
}
