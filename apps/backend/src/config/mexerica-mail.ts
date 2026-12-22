import { bool } from './env'

/** The E-mail plugin (MEP-1587), off by default. Read each time. */
export function mexericaMailConfig() {
  return {
    get enabled() {
      return bool('MEXERICA_MAIL', false)
    },
    /** Outlook accounts in it, off by default. Switching it off stops the connected ones at once. */
    get outlook() {
      return bool('MEXERICA_MAIL_OUTLOOK', false)
    },
  }
}
