import * as catalogConnection from './composio-connections'
import * as googleCalendar from './google-calendar'
import * as mailSignIn from './mail-sign-in'
import * as officialMcp from './official-mcp'
import * as personalInbox from './personal-inbox'
import * as todoist from './todoist'

// Sign-ins the main process finishes and then tells the page about.
export const SIGN_IN_CALLBACKS: [
  kind: string,
  isCallback: (url: string) => boolean,
  complete: (url: string) => Promise<unknown>,
  channel: string,
][] = [
  [
    'catalog_connection',
    catalogConnection.isCatalogConnectionUrl,
    catalogConnection.completeCatalogConnectionUrl,
    'deep-link:catalog-connection',
  ],
  [
    'official_mcp',
    officialMcp.isOfficialMcpUrl,
    officialMcp.completeOfficialMcpUrl,
    'deep-link:official-mcp',
  ],
  [
    'google_calendar',
    googleCalendar.isGoogleCalendarUrl,
    googleCalendar.completeGoogleCalendarUrl,
    'deep-link:google-calendar',
  ],
  ['todoist', todoist.isTodoistUrl, todoist.completeTodoistUrl, 'deep-link:todoist'],
  [
    'personal_inbox',
    personalInbox.isPersonalInboxUrl,
    personalInbox.completePersonalInboxUrl,
    'deep-link:personal-inbox',
  ],
  [
    'mail_sign_in',
    mailSignIn.isMailSignInUrl,
    mailSignIn.completeMailSignIn,
    'deep-link:mail-sign-in',
  ],
]
