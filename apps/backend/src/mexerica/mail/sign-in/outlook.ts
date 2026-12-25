// Microsoft's side of signing in: Outlook.com and Microsoft 365, always as the person and never as the app.
import { config } from '@/config'
import { microsoftEmail } from '@/lib/personal-credentials/microsoft'

import { callbackUri } from '../../google-calendar/availability'
import { defaultFetch } from '../../google-calendar/google-http'
import { codeChallenge } from '../../google-calendar/google-oauth'
import { mailErrors } from '../errors'

import type { GivenTokens, OAuthClient, SignInSide } from './providers'
import type { GoogleFetch } from '../../google-calendar/google-http'
import type { MailAccess } from '../contract'

export const GRAPH_API = 'https://graph.microsoft.com/v1.0'
const CALLBACK = '/mexerica-mail/oauth/outlook/callback'
/** `common` takes personal accounts and those of any organization. */
const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0'
const GRAPH = 'https://graph.microsoft.com/'
const TIMEOUT_MS = 15_000
const SCOPES: Record<MailAccess, string> = {
  read: 'Mail.Read',
  organize: 'Mail.ReadWrite',
  send: 'Mail.Send',
}
/** Microsoft wants the person: signed out, blocked, or asked again by their organization. */
const ENDED = ['invalid_grant', 'interaction_required', 'consent_required', 'login_required']

class MicrosoftError extends Error {
  constructor(readonly reason: string) {
    super(`Microsoft answered ${reason}`)
    this.name = 'MicrosoftError'
  }
}

/** `User.Read` only says whose mailbox it is; `offline_access` keeps it working later. */
const scopesFor = (access: MailAccess[]) =>
  ['offline_access', `${GRAPH}User.Read`, ...access.map((each) => GRAPH + SCOPES[each])].join(' ')

function outlookClient(): OAuthClient | null {
  const { enabled, clientId, clientSecret } = config.mexericaMail.outlookDirect

  return enabled && clientId && clientSecret ? { clientId, clientSecret } : null
}

async function tokens(
  { clientId, clientSecret }: OAuthClient,
  body: Record<string, string>,
  fetchImpl: GoogleFetch = defaultFetch,
  now = Date.now(),
): Promise<GivenTokens> {
  const answer = await fetchImpl(`${AUTHORITY}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      ...body,
    }).toString(),
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const given = ((await answer.json().catch(() => null)) ?? {}) as Record<string, unknown>

  if (!answer.ok || typeof given.access_token !== 'string')
    throw new MicrosoftError(typeof given.error === 'string' ? given.error : String(answer.status))

  return {
    accessToken: given.access_token,
    refreshToken: typeof given.refresh_token === 'string' ? given.refresh_token : null,
    expiresAt: typeof given.expires_in === 'number' ? now + given.expires_in * 1000 : null,
    scopes: typeof given.scope === 'string' ? given.scope.split(' ') : [],
  }
}

export const outlookSide: SignInSide = {
  client: outlookClient,
  offered: () => !!outlookClient() && !!callbackUri(CALLBACK),
  off: mailErrors.outlookOff,
  unreachable: mailErrors.outlookUnreachable,

  authorizeUrl: ({ clientId }, { state, verifier, access, address }) =>
    `${AUTHORITY}/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUri(CALLBACK)!,
      response_type: 'code',
      response_mode: 'query',
      scope: scopesFor(access),
      state,
      code_challenge: codeChallenge(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
      ...(address ? { login_hint: address } : {}),
    }).toString()}`,

  exchange: (client, { code, verifier, access }, fetchImpl) =>
    tokens(
      client,
      {
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: callbackUri(CALLBACK)!,
        scope: scopesFor(access),
      },
      fetchImpl,
    ),
  renew: (client, { refreshToken, access }, fetchImpl, now) =>
    tokens(
      client,
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: scopesFor(access),
      },
      fetchImpl,
      now,
    ),
  ended: (error) => error instanceof MicrosoftError && ENDED.includes(error.reason),

  /** Microsoft also names what the person allowed before; only what was asked now counts. */
  access({ scopes }, asked) {
    const given = scopes.map((scope) => scope.replace(GRAPH, '').toLowerCase())

    return asked.filter((each) => given.includes(SCOPES[each].toLowerCase()))
  },

  /** Asks for the inbox too: some accounts of an organization have no mailbox to read. */
  async identity({ accessToken }, fetchImpl = defaultFetch) {
    const ask = async (path: string) => {
      const answer = await fetchImpl(`${GRAPH_API}${path}`, {
        headers: { authorization: `Bearer ${accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!answer.ok) throw new Error('No Outlook mailbox')

      return (await answer.json()) as Record<string, unknown>
    }
    const me = await ask('/me?$select=id,mail,userPrincipalName')
    const address = microsoftEmail(me)

    if (
      typeof me.id !== 'string' ||
      typeof address !== 'string' ||
      !/^[^@\s#]+@[^@\s]+$/u.test(address)
    )
      throw new Error('No Outlook address')
    await ask('/me/mailFolders/inbox?$select=id')

    return { subject: me.id, address: address.toLowerCase() }
  },
}
