import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { callbackUri, googleCalendarAvailable } from './availability'
import { CALENDAR_LIST_SCOPE } from './google-oauth'

export const AGENT_CALLBACK = '/agent/oauth/callback'
export const AGENT_SCOPES = [
  'openid',
  'email',
  CALENDAR_LIST_SCOPE,
  'https://www.googleapis.com/auth/calendar.events.readonly',
] as const

export function agentCalendarEnabled(): boolean {
  return config.mexericaGoogleCalendar.agentEnabled
}

export function agentOAuth() {
  const {
    clientId: manualId,
    agentClientId: clientId,
    agentClientSecret: clientSecret,
  } = config.mexericaGoogleCalendar
  const redirectUri = callbackUri(`/mexerica/google-calendar${AGENT_CALLBACK}`)

  if (
    !agentCalendarEnabled() ||
    !googleCalendarAvailable() ||
    !clientId ||
    !clientSecret ||
    clientId === manualId?.trim() ||
    clientId === config.auth.google.clientId?.trim() ||
    !redirectUri
  ) {
    throw new AppError(404, 'google_calendar_unavailable', 'Google Calendar is not available')
  }

  return { client: { clientId, clientSecret }, redirectUri }
}

export function agentAuthorizationAvailable(): boolean {
  try {
    agentOAuth()

    return true
  } catch {
    return false
  }
}

export function validAgentScopes(scopes: string[]): boolean {
  const normalized = new Set(
    scopes.map((scope) =>
      scope === 'https://www.googleapis.com/auth/userinfo.email' ? 'email' : scope,
    ),
  )

  return normalized.size === AGENT_SCOPES.length && AGENT_SCOPES.every((s) => normalized.has(s))
}
