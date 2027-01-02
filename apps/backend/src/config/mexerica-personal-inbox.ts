import { optional, optionalList } from './env'

/**
 * The person's own Slack and Asana in the Inbox. `MEXERICA_PERSONAL_INBOX` is `everyone`, off (also
 * 0, false or no), or, for anything else, only the teams listed. Its apps are separate from the ones
 * the Agents use. Read each time.
 */
export function mexericaPersonalInboxConfig() {
  return {
    get enabled() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_PERSONAL_INBOX') ?? '')
    },
    get everyone() {
      return /^everyone$/iu.test(optional('MEXERICA_PERSONAL_INBOX') ?? '')
    },
    get teams() {
      return optionalList('MEXERICA_PERSONAL_INBOX_TEAMS')
    },
    get slack() {
      return {
        clientId: optional('SLACK_INBOX_CLIENT_ID'),
        clientSecret: optional('SLACK_INBOX_CLIENT_SECRET'),
        signingSecret: optional('SLACK_INBOX_SIGNING_SECRET'),
      }
    },
    get asana() {
      return {
        clientId: optional('ASANA_INBOX_CLIENT_ID'),
        clientSecret: optional('ASANA_INBOX_CLIENT_SECRET'),
      }
    },
  }
}
