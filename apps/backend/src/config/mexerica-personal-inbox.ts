import { optional } from './env'

/**
 * The person's own Slack and Asana in the Inbox: on unless `MEXERICA_PERSONAL_INBOX` is 0, false,
 * no or off. Its apps are separate from the ones the Agents use. Read each time.
 */
export function mexericaPersonalInboxConfig() {
  return {
    get enabled() {
      return !/^(?:0|false|no|off)$/iu.test(optional('MEXERICA_PERSONAL_INBOX') ?? '')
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
