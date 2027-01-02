import {
  googleCalendarMissing,
  isGoogleAuthorizeUrl,
  newInitiator,
  parseGoogleCalendarAccount,
  parseGoogleCalendarCalendars,
  parseGoogleCalendarState,
} from '../../shared/mexerica/google-calendar.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo } from '../atlas/error.ts'

import { appCallbackUrl } from './app-callback.ts'

import type {
  GoogleCalendarAccount,
  GoogleCalendarAccountChange,
  GoogleCalendarCalendar,
  GoogleCalendarReturn,
  GoogleCalendarState,
} from '../../shared/mexerica/google-calendar.ts'
import type { SignedIn } from '../account-request.ts'

const HOST = 'google-calendar-callback'
const PENDING_MS = 10 * 60 * 1000

export const WRITE = { retry: false, noRedirect: true } as const

/**
 * The Google sign-in this app instance started. The initiator is drawn fresh for each one and never
 * leaves main except to the server, so only this instance can finish it; a newer start replaces it.
 */
let pending: {
  account: SignedIn
  teamId: string
  initiator: string
  expiresAt: number
  busy?: boolean
} | null = null

const enc = encodeURIComponent

export function calendarPath(teamId: string, ...rest: string[]) {
  return [`/teams/${enc(teamId)}/google-calendar`, ...rest.map(enc)].join('/')
}

function current() {
  if (pending && (pending.expiresAt <= Date.now() || pending.account.signal.aborted)) pending = null

  return pending
}

export function parsed<T>(value: T | null): T {
  if (value === null) throw new Error('The server sent a reply the app does not understand.')

  return value
}

/** The person's calendars; null on a server from before them, which hides the screen. */
export async function listGoogleCalendar(teamId: string): Promise<GoogleCalendarState | null> {
  try {
    return parseGoogleCalendarState(
      await call('GET', calendarPath(teamId), undefined, { noRedirect: true }),
    )
  } catch (err) {
    if (googleCalendarMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Starts a Google sign-in and returns Google's page for the system browser. */
export async function startGoogleCalendar(teamId: string): Promise<string> {
  const account = await signedIn()
  const initiator = newInitiator()
  const started = await call<{ authorizeUrl?: unknown }>(
    'POST',
    calendarPath(teamId, 'start'),
    { initiator },
    { ...WRITE, account },
  )

  if (!isGoogleAuthorizeUrl(started.authorizeUrl)) {
    throw new Error('The server returned a sign-in link the app does not open.')
  }
  pending = { account, teamId, initiator, expiresAt: Date.now() + PENDING_MS }

  return started.authorizeUrl
}

export function isGoogleCalendarUrl(rawUrl: string): boolean {
  return appCallbackUrl(rawUrl, HOST) !== null
}

/**
 * Finishes the sign-in the browser returned from, with the initiator kept here. A return for a
 * sign-in this instance did not start, or one being finished, does nothing on the server.
 */
export async function completeGoogleCalendarUrl(
  rawUrl: string,
): Promise<GoogleCalendarReturn | null> {
  const params = appCallbackUrl(rawUrl, HOST)?.searchParams

  if (!params) return null
  const entry = current()
  const state = params.get('state')
  const code = params.get('code')
  const error = params.get('error')

  if (!entry) return { error: error ?? 'google_calendar_not_found' }
  if (entry.busy) return null
  const { teamId } = entry

  if (error || !state || !code) {
    pending = null

    return { teamId, error: error ?? 'google_calendar_not_found' }
  }
  entry.busy = true
  try {
    const account = parseGoogleCalendarAccount(
      await call(
        'POST',
        calendarPath(teamId, 'complete'),
        { state, code, initiator: entry.initiator },
        { ...WRITE, account: entry.account },
      ),
    )

    return account ? { teamId, account } : { teamId, error: 'complete_failed' }
  } catch (err) {
    return { teamId, error: atlasErrorInfo(err).code ?? 'complete_failed' }
  } finally {
    if (pending === entry) pending = null
  }
}

/** Disconnects; `revoked: false` means Google did not confirm, so the person revokes there too. */
export async function disconnectGoogleCalendar(
  teamId: string,
  accountId: string,
): Promise<{ revoked: boolean }> {
  const result = await call<{ revoked?: unknown }>(
    'DELETE',
    calendarPath(teamId, 'accounts', accountId),
    undefined,
    WRITE,
  )

  return { revoked: result.revoked === true }
}

export async function updateGoogleCalendarAccount(
  teamId: string,
  accountId: string,
  change: GoogleCalendarAccountChange,
): Promise<GoogleCalendarAccount> {
  const body: GoogleCalendarAccountChange = {
    ...(change.label === undefined ? {} : { label: change.label }),
    ...(change.hiddenCalendarIds === undefined
      ? {}
      : { hiddenCalendarIds: change.hiddenCalendarIds }),
  }

  return parsed(
    parseGoogleCalendarAccount(
      await call('PATCH', calendarPath(teamId, 'accounts', accountId), body, WRITE),
    ),
  )
}

export async function listGoogleCalendarCalendars(
  teamId: string,
  accountId: string,
): Promise<GoogleCalendarCalendar[]> {
  return parsed(
    parseGoogleCalendarCalendars(
      await call('GET', calendarPath(teamId, 'accounts', accountId, 'calendars'), undefined, {
        noRedirect: true,
      }),
    ),
  )
}

/** The calendar channels; starting a sign-in is wired where the system browser opens. */
export const googleCalendarChannels = {
  'mexerica:googleCalendarList': (_e: unknown, teamId: string) => listGoogleCalendar(teamId),
  'mexerica:googleCalendarDisconnect': (_e: unknown, teamId: string, accountId: string) =>
    disconnectGoogleCalendar(teamId, accountId),
  'mexerica:googleCalendarUpdateAccount': (
    _e: unknown,
    teamId: string,
    accountId: string,
    change: GoogleCalendarAccountChange,
  ) => updateGoogleCalendarAccount(teamId, accountId, change),
  'mexerica:googleCalendarCalendars': (_e: unknown, teamId: string, accountId: string) =>
    listGoogleCalendarCalendars(teamId, accountId),
}
