import { bool, optional } from './env'

/** The E-mail plugin (MEP-1587), on by default. Read each time. */
export function mexericaMailConfig() {
  return {
    /** Private preview only, never enabled by the general mail switch. */
    get followUps() {
      return bool('MEXERICA_MAIL_FOLLOW_UPS', false)
    },
    get followUpStock() {
      return bool('MEXERICA_MAIL_FOLLOW_UP_STOCK', false)
    },
    get enabled() {
      return bool('MEXERICA_MAIL', true)
    },
    /**
     * Gmail straight to Google (MEP-1941), with an OAuth client of its own. Offered only when the
     * client is set. Its Google Cloud project serves nothing else: Google revokes by project.
     */
    get gmailDirect() {
      return {
        enabled: bool('MEXERICA_MAIL_GMAIL_DIRECT', true),
        clientId: optional('GOOGLE_GMAIL_OAUTH_CLIENT_ID')?.trim(),
        clientSecret: optional('GOOGLE_GMAIL_OAUTH_CLIENT_SECRET'),
      }
    },
    /** Outlook.com and Microsoft 365 straight to Microsoft (MEP-1942). Offered only with a client. */
    get outlookDirect() {
      return {
        enabled: bool('MEXERICA_MAIL_OUTLOOK_DIRECT', true),
        clientId: optional('MICROSOFT_MAIL_OAUTH_CLIENT_ID')?.trim(),
        clientSecret: optional('MICROSOFT_MAIL_OAUTH_CLIENT_SECRET'),
      }
    },
  }
}
