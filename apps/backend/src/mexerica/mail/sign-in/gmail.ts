// Gmail's side of signing in: its own OAuth client, the scopes each permission needs, and who signed in.
import { config } from '@/config'

import { callbackUri } from '../../google-calendar/availability'
import { defaultFetch, GoogleCalendarError } from '../../google-calendar/google-http'
import {
  accountOf,
  authorizeUrl,
  exchangeCode,
  refreshTokens,
  revokeGrant,
} from '../../google-calendar/google-oauth'
import { gmailSuspended } from '../../gmail-suspension'
import { forgetGoogleRevocations, queueGoogleRevocation } from '../../google-direct-revocations'
import { mailErrors } from '../errors'
import { GMAIL_API } from '../gmail-direct'

import type { MailAccess } from '../contract'
import type { OAuthClient, SignInSide } from './providers'

const GMAIL_CALLBACK = '/mexerica-mail/oauth/gmail/callback'

/** `gmail.modify` would also let Google accept a send; E-mail still asks for `send` by name. */
const GMAIL_SCOPES: Record<MailAccess, string> = {
  read: 'https://www.googleapis.com/auth/gmail.readonly',
  organize: 'https://www.googleapis.com/auth/gmail.modify',
  send: 'https://www.googleapis.com/auth/gmail.send',
}

/** Google writes the project's number first in every client id. */
const projectOf = (clientId: string) => /^\d+(?=-)/u.exec(clientId)?.[0] ?? clientId

/** Not offered from the Calendar's project: ending one permission there would end the other. */
function gmailClient(): OAuthClient | null {
  const { enabled, clientId, clientSecret } = config.mexericaMail.gmailDirect
  const { clientId: calendar, agentClientId } = config.mexericaGoogleCalendar

  if (!enabled || !clientId || !clientSecret) return null
  const shared = [calendar, agentClientId].some((id) => id && projectOf(id) === projectOf(clientId))

  return shared ? null : { clientId, clientSecret }
}

export const gmailSide: SignInSide = {
  client: gmailClient,
  offered: () => !!gmailClient() && !!callbackUri(GMAIL_CALLBACK),
  off: mailErrors.gmailOff,
  suspended: (scope) => gmailSuspended(scope),
  unreachable: mailErrors.gmailUnreachable,

  /** The exact permissions, never the ones granted before: Google would add other products to those. */
  authorizeUrl(client, { state, verifier, access, address }) {
    const url = new URL(
      authorizeUrl({
        clientId: client.clientId,
        redirectUri: callbackUri(GMAIL_CALLBACK)!,
        state,
        verifier,
        scopes: ['openid', 'email', ...access.map((each) => GMAIL_SCOPES[each])],
      }),
    )

    if (address) url.searchParams.set('login_hint', address)

    return url.href
  },

  exchange: (client, { code, verifier }, fetchImpl) =>
    exchangeCode(client, { code, verifier, redirectUri: callbackUri(GMAIL_CALLBACK)! }, fetchImpl),
  renew: (client, { refreshToken }, fetchImpl, now) =>
    refreshTokens(client, refreshToken, fetchImpl, now),
  ended: (error) => error instanceof GoogleCalendarError && error.reason === 'invalid_grant',

  /** The person may have unticked some of them on Google's page. */
  access: ({ scopes }, asked) => asked.filter((each) => scopes.includes(GMAIL_SCOPES[each])),

  /** The mailbox's address can differ from the account's e-mail. */
  async identity({ accessToken }, fetchImpl = defaultFetch) {
    const { subject } = await accountOf(accessToken, fetchImpl)
    const answer = await fetchImpl(`${GMAIL_API}/profile`, {
      headers: { authorization: `Bearer ${accessToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
    const profile = (await answer.json().catch(() => null)) as { emailAddress?: unknown } | null

    if (!answer.ok || typeof profile?.emailAddress !== 'string') throw new Error('No Gmail mailbox')

    return { subject, address: profile.emailAddress.toLowerCase() }
  },

  revocation: {
    now: revokeGrant,
    later: (scope, subject, token) =>
      queueGoogleRevocation({ ...scope, provider: 'gmail', subject, token }),
    forget: forgetGoogleRevocations,
  },
}
