import { config } from '@/config'
import { publicBackendUrl } from '@/lib/claude-code-preview/runtime-backend-url'
import { AppError } from '@/lib/errors'

import { sealAvailable } from './seal'

import type { GoogleClient } from './google-oauth'

/** The fixed path Google returns to, registered on the Calendar OAuth client. */
export const CALLBACK_PATH = '/mexerica/google-calendar/oauth/callback'

/** The callback on this server's public https origin, or null when it has none. */
export function callbackUri(path = CALLBACK_PATH): string | null {
  const base = publicBackendUrl()

  return base?.startsWith('https://') ? `${base.replace(/\/$/u, '')}${path}` : null
}

/** Whether people on this server may connect (and use) a Google Calendar now. */
export function googleCalendarAvailable(): boolean {
  const settings = config.mexericaGoogleCalendar

  return Boolean(
    settings.enabled &&
    settings.clientId &&
    settings.clientSecret &&
    sealAvailable(settings) &&
    callbackUri(),
  )
}

export function requireGoogleCalendar(): void {
  if (!googleCalendarAvailable()) {
    throw new AppError(404, 'google_calendar_unavailable', 'Google Calendar is not available')
  }
}

export function calendarClient(): GoogleClient {
  const settings = config.mexericaGoogleCalendar

  if (!settings.clientId || !settings.clientSecret) {
    throw new AppError(404, 'google_calendar_unavailable', 'Google Calendar is not available')
  }

  return { clientId: settings.clientId, clientSecret: settings.clientSecret }
}
