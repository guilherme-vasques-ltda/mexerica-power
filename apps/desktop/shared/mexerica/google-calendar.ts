/**
 * The person's calendars (MEP-1073 Google, MEP-1074 links), as the server lists them under
 * `/teams/:teamId/google-calendar`. Google's tokens never reach the app: it only sees the accounts,
 * which calendars a Bot may read, events the person opens here, and read-only calendar links.
 */
import { oneOf, record, strings, text, textOrNull } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export { newInitiator } from './official-mcp.ts'

export * from './google-calendar-events.ts'

const AGENT_STATUSES = ['not_connected', 'pending', 'active', 'closing'] as const

export type GoogleCalendarAgentStatus = (typeof AGENT_STATUSES)[number]

export type GoogleCalendarAccount = {
  id: string
  email: string
  label: string | null
  status: 'active' | 'reconnect'
  agentStatus?: GoogleCalendarAgentStatus
  hiddenCalendarIds: string[]
  createdAt: string
}

export type GoogleCalendarAgentAction = 'authorize' | 'cancel' | 'revoke' | 'closing'

export function googleCalendarAgentAction(
  account: Pick<GoogleCalendarAccount, 'status' | 'agentStatus'>,
  authorizationAvailable: boolean,
): GoogleCalendarAgentAction | null {
  if (account.agentStatus === 'active') return 'revoke'
  if (account.agentStatus === 'pending') return 'cancel'
  if (account.agentStatus === 'closing') return 'closing'

  return authorizationAvailable &&
    account.status === 'active' &&
    account.agentStatus === 'not_connected'
    ? 'authorize'
    : null
}

export function googleCalendarVisibilityIsPreference(
  authorizationAvailable: boolean,
  status?: GoogleCalendarAgentStatus,
): boolean {
  return authorizationAvailable && status !== 'active'
}

export type GoogleCalendarFeed = {
  id: string
  name: string
  /** A short hint of the link, never the link itself. */
  urlHint: string
  status: 'ok' | 'error' | 'pending'
  lastCheckedAt: string | null
  createdAt: string
}

export type GoogleCalendarState = {
  google: { available: boolean; agentAuthorizationAvailable?: boolean }
  feeds: { available: boolean }
  accounts: GoogleCalendarAccount[]
  feedList: GoogleCalendarFeed[]
}

/** What the person writes for one event; inviting by e-mail is only ever their own action. */
export type GoogleCalendarEventInput = {
  title?: string
  start?: string
  end?: string
  allDay?: boolean
  timeZone?: string
  location?: string
  description?: string
  attendees?: string[]
}

export type GoogleCalendarAccountChange = { label?: string | null; hiddenCalendarIds?: string[] }

/** Where an event lives on Google, for editing or removing it. */
export type GoogleCalendarEventRef = {
  accountId: string
  calendarId: string
  eventId?: string
  /** The version a change was made over; the server refuses it when there is a newer one. */
  version?: string
}

/** What the browser's return finished: the account, or why it did not. */
export type GoogleCalendarReturn =
  { teamId: string; account: GoogleCalendarAccount } | { teamId?: string; error: string }

export type GoogleCalendarAgentReturn = { teamId: string } & (
  { authorized: true } | { error: string }
)

export const LABEL_MAX = 40
export const FEED_NAME_MAX = 60
/** The longest window the server lists events for. */
export const EVENTS_WINDOW_DAYS = 62

export function parseGoogleCalendarAccount(value: unknown): GoogleCalendarAccount | null {
  const row = record(value)
  const hidden = strings(row?.hiddenCalendarIds)

  if (
    !row ||
    !text(row.id) ||
    !text(row.email) ||
    !textOrNull(row.label ?? null) ||
    !oneOf(row.status, ['active', 'reconnect'] as const) ||
    !hidden ||
    !text(row.createdAt)
  ) {
    return null
  }

  return {
    id: row.id,
    email: row.email,
    label: (row.label as string | null | undefined) ?? null,
    status: row.status,
    ...(oneOf(row.agentStatus, AGENT_STATUSES) ? { agentStatus: row.agentStatus } : {}),
    hiddenCalendarIds: hidden,
    createdAt: row.createdAt,
  }
}

export function parseGoogleCalendarFeed(value: unknown): GoogleCalendarFeed | null {
  const row = record(value)

  if (
    !row ||
    !text(row.id) ||
    !text(row.name) ||
    !text(row.urlHint) ||
    !oneOf(row.status, ['ok', 'error', 'pending'] as const) ||
    !textOrNull(row.lastCheckedAt ?? null) ||
    !text(row.createdAt)
  ) {
    return null
  }

  return {
    id: row.id,
    name: row.name,
    urlHint: row.urlHint,
    status: row.status,
    lastCheckedAt: (row.lastCheckedAt as string | null | undefined) ?? null,
    createdAt: row.createdAt,
  }
}

const available = (value: unknown) => record(value)?.available === true

/**
 * The person's calendars; a reply in another shape counts as none. A server from before the
 * calendar links sends no `feeds`, which reads as not available.
 */
export function parseGoogleCalendarState(value: unknown): GoogleCalendarState | null {
  const body = record(value)
  const google = record(body?.google)

  if (body?.version !== 1 || !google || !Array.isArray(body.accounts)) return null
  const feeds = available(body.feeds)

  return {
    google: {
      available: google.available === true,
      ...(typeof google.agentAuthorizationAvailable === 'boolean'
        ? { agentAuthorizationAvailable: google.agentAuthorizationAvailable }
        : {}),
    },
    feeds: { available: feeds },
    accounts: body.accounts.flatMap((item) => parseGoogleCalendarAccount(item) ?? []),
    feedList:
      feeds && Array.isArray(body.feedList)
        ? body.feedList.flatMap((item) => parseGoogleCalendarFeed(item) ?? [])
        : [],
  }
}

/** A server from before calendars answers 404: the Calendars screen stays hidden. */
export const googleCalendarMissing = officialMcpMissing

/** The Google sign-in page: https on accounts.google.com only, no user, password or port. */
export function isGoogleAuthorizeUrl(value: unknown): value is string {
  const url = typeof value === 'string' ? URL.parse(value) : null

  return (
    url?.protocol === 'https:' &&
    url.hostname === 'accounts.google.com' &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  )
}

/** A calendar link the server accepts: https or webcal, never plain http. */
export function isFeedUrl(value: string): boolean {
  const url = URL.parse(value.trim())

  return (url?.protocol === 'https:' || url?.protocol === 'webcal:') && url.hostname !== ''
}

export type GoogleCalendarError =
  'cancelled' | 'expired' | 'unavailable' | 'wrong_scopes' | 'failed'

const ERRORS: Record<string, GoogleCalendarError> = {
  access_denied: 'cancelled',
  google_calendar_not_ready: 'expired',
  google_calendar_not_found: 'expired',
  google_calendar_unavailable: 'unavailable',
  google_calendar_wrong_scopes: 'wrong_scopes',
}

export const googleCalendarError = (code: string | undefined): GoogleCalendarError =>
  code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : 'failed'

export type FeedError =
  'invalid' | 'private_address' | 'unreachable' | 'too_large' | 'not_calendar' | 'limit' | 'failed'

const FEED_ERRORS: Record<string, FeedError> = {
  feed_url_invalid: 'invalid',
  feed_private_address: 'private_address',
  feed_unreachable: 'unreachable',
  feed_too_large: 'too_large',
  feed_not_calendar: 'not_calendar',
  feed_limit: 'limit',
}

export const feedError = (code: string | undefined): FeedError =>
  code && Object.hasOwn(FEED_ERRORS, code) ? FEED_ERRORS[code] : 'failed'
