import { bool, optional } from './env'

/** The E-mail plugin (MEP-1587), on by default. Read each time. */
export function mexericaMailConfig() {
  return {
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
  }
}
