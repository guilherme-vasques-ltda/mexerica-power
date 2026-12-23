// Gmail's side of signing in: its own OAuth client, the scopes each permission needs, and who signed in.
import { config } from '@/config'

import { callbackUri } from '../../google-calendar/availability'
import { defaultFetch } from '../../google-calendar/google-http'
import {
  accountOf,
  authorizeUrl,
  exchangeCode,
  refreshTokens,
} from '../../google-calendar/google-oauth'
import { GMAIL_API } from '../gmail-direct'

import type { GoogleFetch } from '../../google-calendar/google-http'
import type { GoogleClient, GoogleTokens } from '../../google-calendar/google-oauth'
import type { MailAccess } from '../contract'

export const GMAIL_CALLBACK = '/mexerica-mail/oauth/gmail/callback'

/** `gmail.modify` would also let Google accept a send; E-mail still asks for `send` by name. */
export const GMAIL_SCOPES: Record<MailAccess, string> = {
  read: 'https://www.googleapis.com/auth/gmail.readonly',
  organize: 'https://www.googleapis.com/auth/gmail.modify',
  send: 'https://www.googleapis.com/auth/gmail.send',
}

/** Google writes the project's number first in every client id. */
const projectOf = (clientId: string) => /^\d+(?=-)/u.exec(clientId)?.[0] ?? clientId

/** Not offered from the Calendar's project: ending one permission there would end the other. */
export function gmailClient(): GoogleClient | null {
  const { enabled, clientId, clientSecret } = config.mexericaMail.gmailDirect
  const { clientId: calendar, agentClientId } = config.mexericaGoogleCalendar

  if (!enabled || !clientId || !clientSecret) return null
  const shared = [calendar, agentClientId].some((id) => id && projectOf(id) === projectOf(clientId))

  return shared ? null : { clientId, clientSecret }
}

export const gmailSignInOffered = () => !!gmailClient() && !!callbackUri(GMAIL_CALLBACK)

/** The exact permissions, never the ones granted before: Google would add other products to those. */
export function gmailAuthorizeUrl(
  client: GoogleClient,
  args: { state: string; verifier: string; access: MailAccess[]; address?: string },
): string {
  const url = new URL(
    authorizeUrl({
      clientId: client.clientId,
      redirectUri: callbackUri(GMAIL_CALLBACK)!,
      state: args.state,
      verifier: args.verifier,
      scopes: ['openid', 'email', ...args.access.map((access) => GMAIL_SCOPES[access])],
    }),
  )

  if (args.address) url.searchParams.set('login_hint', args.address)

  return url.href
}

export const gmailExchange = (
  client: GoogleClient,
  args: { code: string; verifier: string },
  fetchImpl?: GoogleFetch,
) => exchangeCode(client, { ...args, redirectUri: callbackUri(GMAIL_CALLBACK)! }, fetchImpl)

export const gmailRenew = refreshTokens

/** The person may have unticked some of them on Google's page. */
export const gmailAccess = ({ scopes }: GoogleTokens, asked: MailAccess[]): MailAccess[] =>
  asked.filter((access) => scopes.includes(GMAIL_SCOPES[access]))

/** Google's id for the account and the address of its mailbox, which can differ from its e-mail. */
export async function gmailIdentity(
  { accessToken }: GoogleTokens,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<{ subject: string; address: string }> {
  const { subject } = await accountOf(accessToken, fetchImpl)
  const answer = await fetchImpl(`${GMAIL_API}/profile`, {
    headers: { authorization: `Bearer ${accessToken}` },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  const profile = (await answer.json().catch(() => null)) as { emailAddress?: unknown } | null

  if (!answer.ok || typeof profile?.emailAddress !== 'string') throw new Error('No Gmail mailbox')

  return { subject, address: profile.emailAddress.toLowerCase() }
}
