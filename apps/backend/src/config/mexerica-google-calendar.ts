import { bool, optional } from './env'

/**
 * The person's own Google Calendar, connected straight to Google (MEP-1073): only calendar scopes,
 * with an OAuth client of its own, apart from the app's Google sign-in. On by default; offered only
 * when the client and the encryption key are set. Calendars by link (ICS) have a switch of their own.
 */
export function mexericaGoogleCalendarConfig() {
  return {
    enabled: bool('MEXERICA_GOOGLE_CALENDAR', true),
    feedsEnabled: bool('MEXERICA_CALENDAR_FEEDS', true),
    clientId: optional('GOOGLE_CALENDAR_OAUTH_CLIENT_ID'),
    clientSecret: optional('GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET'),
    agentEnabled: bool('MEXERICA_GOOGLE_CALENDAR_AGENT', false),
    agentClientId: optional('GOOGLE_CALENDAR_AGENT_OAUTH_CLIENT_ID')?.trim(),
    agentClientSecret: optional('GOOGLE_CALENDAR_AGENT_OAUTH_CLIENT_SECRET'),
    encryptionKey: optional('MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY'),
    encryptionKeyPrevious: optional('MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY_PREVIOUS'),
    encryptionKeyId: optional('MEXERICA_GOOGLE_CALENDAR_ENCRYPTION_KEY_ID') ?? 'default',
  }
}
