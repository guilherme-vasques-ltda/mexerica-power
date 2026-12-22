import { isAllowedRedirectUri, isLoopbackHost } from '@/lib/oauth/redirect-uri'
import { verifyPkceS256 } from '@/lib/oauth/tokens'
import { logEvent } from '@/lib/observability'

import { CONSENT_PATH, issuerUrl, resourceUrl, SCOPE } from './contract'
import { callerOverLimit, overLimit } from './limits'
import { messagePage, pageHeaders, pageLanguage } from './pages'
import {
  endConnectionByKey,
  findConnection,
  findExternalClient,
  grantHolder,
  issueKeys,
  openRequest,
  registerExternalClient,
  renewalOf,
  spendKey,
  startConnection,
} from './store'

import type { ExternalMcpDeps } from './contract'
import type { ExternalConnection } from './collections'
import type { Context, Hono } from 'hono'

const MAX_REDIRECTS = 10
const MAX_URI = 2000
/** An access key lasts ten minutes, so an app needs about six an hour. */
const RENEWALS_PER_HOUR = 60
const PARAMS = [
  'response_type',
  'client_id',
  'redirect_uri',
  'state',
  'scope',
  'code_challenge',
  'code_challenge_method',
  'resource',
]

function usableRedirect(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_URI || !isAllowedRedirectUri(value))
    return false
  const url = new URL(value)

  return !url.hash && !url.username && !url.password
}

/** Exact, except the port of an app on the person's computer, which it picks as it opens (RFC 8252, 7.3). */
export function redirectMatches(registered: string, asked: string) {
  if (registered === asked) return true
  if (!usableRedirect(asked)) return false
  const [a, b] = [new URL(registered), new URL(asked)]

  if (a.protocol !== 'http:' || !isLoopbackHost(a.hostname)) return false
  a.port = ''
  b.port = ''

  return a.href === b.href
}

/** The app's own return address, carrying the answer and who it comes from (RFC 9207). */
export function returnTo(
  deps: ExternalMcpDeps,
  request: { redirectUri: string; state: string },
  answer: Record<string, string>,
) {
  const url = new URL(request.redirectUri)

  for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value)
  if (request.state) url.searchParams.set('state', request.state)
  url.searchParams.set('iss', issuerUrl(deps))

  return url.toString()
}

const printable = (value: unknown) =>
  typeof value === 'string'
    ? Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
        .slice(0, 80)
        .join('') || null
    : null

const refuse = (c: Context, error: string, status: 400 | 429 = 400) => c.json({ error }, status)

async function tokens(c: Context, connection: ExternalConnection) {
  const keys = await issueKeys(connection)

  return c.json({
    access_token: keys.access,
    token_type: 'Bearer',
    expires_in: keys.expiresIn,
    refresh_token: keys.refresh,
    scope: SCOPE,
  })
}

export function registerOauth(app: Hono, deps: ExternalMcpDeps) {
  app.post('/register', async (c) => {
    if (await callerOverLimit(c, 'register', 100, 3600)) return refuse(c, 'rate_limited', 429)
    const body = (await c.req.json().catch(() => null)) as {
      redirect_uris?: unknown
      client_name?: unknown
    } | null
    const uris: unknown[] = Array.isArray(body?.redirect_uris) ? body.redirect_uris : []

    if (!uris.length || uris.length > MAX_REDIRECTS || !uris.every(usableRedirect))
      return refuse(c, 'invalid_redirect_uri')
    const client = await registerExternalClient(printable(body?.client_name), uris)

    return c.json(
      {
        client_id: client._id,
        ...(client.name ? { client_name: client.name } : {}),
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope: SCOPE,
      },
      201,
    )
  })

  app.get('/authorize', async (c) => {
    pageHeaders(c)
    const lang = pageLanguage(c)

    if (await callerOverLimit(c, 'authorize', 60, 3600))
      return c.html(messagePage(lang, 'tooMany'), 429)
    const q = (name: string) => c.req.query(name) ?? ''
    const repeated = PARAMS.some((name) => (c.req.queries(name)?.length ?? 0) > 1)
    const client = repeated ? null : await findExternalClient(q('client_id'))
    const redirectUri = q('redirect_uri')

    // Until the return address is known to be the app's, nothing goes back to it.
    if (!client?.redirectUris.some((uri) => redirectMatches(uri, redirectUri)))
      return c.html(messagePage(lang, 'invalid'), 400)
    const state = q('state')
    const scopes = q('scope').split(/\s+/u).filter(Boolean)
    const complete =
      q('response_type') === 'code' &&
      q('code_challenge_method') === 'S256' &&
      /^[\w-]{43}$/u.test(q('code_challenge')) &&
      q('resource') === resourceUrl(deps) &&
      state.length <= MAX_URI &&
      scopes.every((scope) => scope === SCOPE)

    // Anyone can register an address, so a link here never forwards there before the person answers.
    if (!complete) return c.html(messagePage(lang, 'invalid'), 400)
    const handle = await openRequest({
      clientId: client._id,
      redirectUri,
      state,
      codeChallenge: q('code_challenge'),
    })

    return c.redirect(`${CONSENT_PATH}?request=${handle}`)
  })

  app.post('/token', async (c) => {
    c.header('Cache-Control', 'no-store')
    const form = await c.req.parseBody()
    const f = (name: string) => (typeof form[name] === 'string' ? form[name] : '')
    const grantType = f('grant_type')

    if (grantType !== 'authorization_code' && grantType !== 'refresh_token')
      return refuse(c, 'unsupported_grant_type')
    if (f('resource') !== resourceUrl(deps)) return refuse(c, 'invalid_target')
    if (!f('client_id')) return refuse(c, 'invalid_request')
    if (!(await findExternalClient(f('client_id')))) return refuse(c, 'invalid_client')

    if (grantType === 'refresh_token') {
      const renewal = await renewalOf(f('refresh_token'), f('client_id'))

      if (renewal && (await overLimit(`renew:${renewal.connectionId}`, RENEWALS_PER_HOUR, 3600))) {
        c.header('Retry-After', '3600')

        return refuse(c, 'rate_limited', 429)
      }
      const spent = await spendKey('refresh', f('refresh_token'), f('client_id'))
      const connection = spent && (await findConnection(spent.connectionId))

      if (!connection || !(await grantHolder(connection))) return refuse(c, 'invalid_grant')

      return tokens(c, connection)
    }
    const code = await spendKey('code', f('code'), f('client_id'))
    const grant = code?.grant

    if (
      !grant ||
      grant.connection.redirectUri !== f('redirect_uri') ||
      !verifyPkceS256(f('code_verifier'), grant.codeChallenge) ||
      !(await grantHolder(grant.connection))
    )
      return refuse(c, 'invalid_grant')
    if (!(await startConnection(grant.connection, code._id))) return refuse(c, 'invalid_grant')
    logEvent('info', 'external_mcp.connected', { team_id: grant.connection.teamId })

    return tokens(c, grant.connection)
  })

  app.post('/revoke', async (c) => {
    c.header('Cache-Control', 'no-store')
    const form = await c.req.parseBody()

    if (typeof form.token !== 'string' || typeof form.client_id !== 'string')
      return refuse(c, 'invalid_request')
    await endConnectionByKey(form.token, form.client_id)

    return c.body(null, 200)
  })
}
