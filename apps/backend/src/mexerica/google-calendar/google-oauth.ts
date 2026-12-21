// Google's OAuth endpoints for the Calendar client: consent, tokens, revocation and the account.
import { createHash } from 'node:crypto'

import { call, defaultFetch, GoogleCalendarError, TIMEOUT_MS } from './google-http'

import type { GoogleFetch } from './google-http'

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'

/** Calendar only: list the calendars and read and change events. No Gmail, Drive or sharing. */
export const CALENDAR_LIST_SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
export const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events'
export const GOOGLE_CALENDAR_SCOPES = [
  'openid',
  'email',
  CALENDAR_LIST_SCOPE,
  CALENDAR_EVENTS_SCOPE,
] as const

export type GoogleClient = { clientId: string; clientSecret: string }

export function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function authorizeUrl(args: {
  clientId: string
  redirectUri: string
  state: string
  verifier: string
  scopes?: readonly string[]
}): string {
  const params = new URLSearchParams({
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    response_type: 'code',
    scope: (args.scopes ?? GOOGLE_CALENDAR_SCOPES).join(' '),
    state: args.state,
    code_challenge: codeChallenge(args.verifier),
    code_challenge_method: 'S256',
    // A refresh token comes only with offline access on a fresh consent; the account is chosen
    // every time, so a person with two Google accounts never connects the wrong one by accident.
    access_type: 'offline',
    prompt: 'consent select_account',
  })

  return `${AUTHORIZE_URL}?${params.toString()}`
}

export type GoogleTokens = {
  accessToken: string
  refreshToken: string | null
  expiresAt: number | null
  scopes: string[]
}

async function tokenRequest(
  body: Record<string, string>,
  fetchImpl: GoogleFetch,
  now: number,
): Promise<GoogleTokens> {
  let res: Response

  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new GoogleCalendarError(0, 'unreachable')
  }
  const raw = (await res.json().catch(() => ({}))) as {
    access_token?: unknown
    expires_in?: unknown
    refresh_token?: unknown
    scope?: unknown
    error?: unknown
  }

  if (!res.ok || typeof raw.access_token !== 'string') {
    throw new GoogleCalendarError(res.status, typeof raw.error === 'string' ? raw.error : 'token')
  }

  return {
    accessToken: raw.access_token,
    refreshToken: typeof raw.refresh_token === 'string' ? raw.refresh_token : null,
    expiresAt: typeof raw.expires_in === 'number' ? now + raw.expires_in * 1000 : null,
    scopes: typeof raw.scope === 'string' ? raw.scope.split(' ').filter(Boolean) : [],
  }
}

export function exchangeCode(
  client: GoogleClient,
  args: { code: string; redirectUri: string; verifier: string },
  fetchImpl: GoogleFetch = defaultFetch,
  now = Date.now(),
): Promise<GoogleTokens> {
  return tokenRequest(
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code: args.code,
      redirect_uri: args.redirectUri,
      code_verifier: args.verifier,
      grant_type: 'authorization_code',
    },
    fetchImpl,
    now,
  )
}

export function refreshTokens(
  client: GoogleClient,
  refreshToken: string,
  fetchImpl: GoogleFetch = defaultFetch,
  now = Date.now(),
): Promise<GoogleTokens> {
  return tokenRequest(
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
    fetchImpl,
    now,
  )
}

/**
 * `revoked` once Google confirms; `unknown` when Google no longer knows this token (already
 * revoked or expired). Anything else throws, so the caller can queue it.
 */
export async function revokeToken(
  token: string,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<'revoked' | 'unknown'> {
  const res = await fetchImpl(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }).toString(),
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  if (res.ok) return 'revoked'
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null

    if (body?.error === 'invalid_token') return 'unknown'
  }
  throw new GoogleCalendarError(res.status, 'revoke')
}

export async function revokeGrant(
  grant: Pick<GoogleTokens, 'refreshToken' | 'accessToken'>,
  fetchImpl?: GoogleFetch,
): Promise<boolean> {
  for (const token of [grant.refreshToken, grant.accessToken]) {
    if (!token) continue
    try {
      await revokeToken(token, fetchImpl)

      return true
    } catch {
      // The other token may still be answered.
    }
  }

  return false
}

/** The Google account behind the token: its stable id and e-mail. */
export async function accountOf(
  accessToken: string,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<{ subject: string; email: string }> {
  const body = (await call(accessToken, 'GET', USERINFO_URL, undefined, fetchImpl)) as {
    sub?: unknown
    email?: unknown
  }

  if (typeof body.sub !== 'string' || !body.sub || typeof body.email !== 'string') {
    throw new GoogleCalendarError(502, 'userinfo')
  }

  return { subject: body.sub, email: body.email }
}
