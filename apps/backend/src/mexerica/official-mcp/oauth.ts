import { createHash, randomBytes } from 'node:crypto'

import { OfficialMcpOAuthError, defaultFetch, send } from './http'
import { sha256 } from './store'

import type { OAuthFetch } from './http'
import type { OfficialMcpProvider } from './providers'
import type { OfficialMcpGrant } from './store'

const TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/u

const includes = (metadata: Record<string, unknown>, key: string, value: string) =>
  Array.isArray(metadata[key]) && (metadata[key] as unknown[]).includes(value)

/**
 * Confirms the provider still publishes exactly the resource, issuer and endpoints fixed for it,
 * with PKCE S256, the code flow, refresh and public clients. Any difference refuses the sign-in;
 * there is no fallback to a weaker mode.
 */
export async function verifyProvider(
  provider: OfficialMcpProvider,
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<void> {
  const resource = await send(fetchImpl, provider.protectedResourceMetadata)
  const prm = resource.body

  if (
    resource.status !== 200 ||
    !prm ||
    prm.resource !== provider.resource ||
    !Array.isArray(prm.authorization_servers) ||
    !prm.authorization_servers.includes(provider.issuer)
  )
    throw new OfficialMcpOAuthError('metadata')
  const server = await send(fetchImpl, provider.authorizationServerMetadata)
  const as = server.body

  if (
    server.status !== 200 ||
    !as ||
    as.issuer !== provider.issuer ||
    as.authorization_endpoint !== provider.authorize ||
    as.token_endpoint !== provider.token ||
    as.registration_endpoint !== provider.register ||
    as.revocation_endpoint !== (provider.revoke ?? undefined) ||
    !includes(as, 'code_challenge_methods_supported', 'S256') ||
    !includes(as, 'response_types_supported', 'code') ||
    !includes(as, 'grant_types_supported', 'authorization_code') ||
    !includes(as, 'grant_types_supported', 'refresh_token') ||
    !includes(as, 'token_endpoint_auth_methods_supported', 'none') ||
    (provider.issInResponse && as.authorization_response_iss_parameter_supported !== true)
  )
    throw new OfficialMcpOAuthError('metadata')
}

/** Registers Mexerica as a public client (RFC 7591) for one exact callback. */
export async function registerClient(
  provider: OfficialMcpProvider,
  redirectUri: string,
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<string> {
  const { status, body } = await send(fetchImpl, provider.register, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Mexerica',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(provider.registersScopes ? { scope: provider.scopes.join(' ') } : {}),
    }),
  })

  if (status === 429) throw new OfficialMcpOAuthError('limited')

  const clientId = body?.client_id

  if (
    (status !== 200 && status !== 201) ||
    typeof clientId !== 'string' ||
    !clientId ||
    clientId.length > 1024 ||
    (body?.token_endpoint_auth_method !== undefined &&
      body.token_endpoint_auth_method !== 'none') ||
    (Array.isArray(body?.redirect_uris) &&
      !(body.redirect_uris as unknown[]).every((uri) => uri === redirectUri))
  )
    throw new OfficialMcpOAuthError('rejected')

  return clientId
}

const random = () => randomBytes(32).toString('base64url')

/**
 * Whether the provider still knows the client, asked at its sign-in page with a callback the client
 * never registered: that starts no sign-in, and the refusal names the client only when it is gone.
 * Anything but an explicit `invalid_client` counts as known.
 */
export async function clientKnown(
  provider: OfficialMcpProvider,
  client: { clientId: string; redirectUri: string },
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<boolean> {
  try {
    const { status, body } = await send(
      fetchImpl,
      authorizeUrl(provider, {
        clientId: client.clientId,
        redirectUri: `${client.redirectUri}/check`,
        state: random(),
        verifier: random(),
      }),
    )

    return !((status === 400 || status === 401) && body?.error === 'invalid_client')
  } catch {
    return true
  }
}

export const challengeOf = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url')

export function authorizeUrl(
  provider: OfficialMcpProvider,
  input: { clientId: string; redirectUri: string; state: string; verifier: string },
): string {
  const url = new URL(provider.authorize)

  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', challengeOf(input.verifier))
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('resource', provider.resource)
  url.searchParams.set('scope', provider.scopes.join(' '))

  return url.href
}

/**
 * The grant in a token response, checked against the contract: a bearer token of sane shape and
 * no scope beyond what was asked. A response that names no scope was granted what was asked.
 */
export function grantOf(
  body: Record<string, unknown> | null,
  requested: readonly string[],
  previous?: Pick<OfficialMcpGrant, 'refreshToken' | 'scopes'>,
  now = Date.now(),
): OfficialMcpGrant {
  const access = body?.access_token
  const refresh = body?.refresh_token
  const expiresIn = body?.expires_in
  const scope = body?.scope

  if (
    typeof access !== 'string' ||
    !TOKEN.test(access) ||
    access.length > 16_384 ||
    typeof body?.token_type !== 'string' ||
    body.token_type.toLowerCase() !== 'bearer' ||
    (refresh !== undefined &&
      refresh !== null &&
      (typeof refresh !== 'string' || !refresh || refresh.length > 16_384)) ||
    (expiresIn !== undefined && (typeof expiresIn !== 'number' || expiresIn <= 0)) ||
    (scope !== undefined && typeof scope !== 'string')
  )
    throw new OfficialMcpOAuthError('rejected')
  const scopes =
    typeof scope === 'string'
      ? scope.split(' ').filter(Boolean)
      : (previous?.scopes ?? [...requested])

  if (!scopes.every((granted) => requested.includes(granted)))
    throw new OfficialMcpOAuthError('rejected')

  return {
    accessToken: access,
    refreshToken: typeof refresh === 'string' ? refresh : (previous?.refreshToken ?? null),
    expiresAt: typeof expiresIn === 'number' ? now + expiresIn * 1000 : null,
    scopes,
  }
}

/** The grant with the account it is for, where the provider names it. */
function withAccount(
  provider: OfficialMcpProvider,
  body: Record<string, unknown> | null,
  grant: OfficialMcpGrant,
): OfficialMcpGrant {
  const sub = body?.sub

  return provider.namesAccount && typeof sub === 'string' && sub && sub.length <= 256
    ? { ...grant, account: sha256(`${provider.id}:${sub}`) }
    : grant
}

const form = (values: Record<string, string>) => new URLSearchParams(values).toString()

async function tokenRequest(
  provider: OfficialMcpProvider,
  values: Record<string, string>,
  fetchImpl: OAuthFetch,
): Promise<Record<string, unknown> | null> {
  const { status, body, retryAfterMs } = await send(fetchImpl, provider.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form(values),
  })

  if (status === 200) return body
  if (status === 400 && body?.error === 'invalid_grant')
    throw new OfficialMcpOAuthError('invalid_grant')
  if ((status === 400 || status === 401) && body?.error === 'invalid_client')
    throw new OfficialMcpOAuthError('invalid_client')
  if (status === 429) throw new OfficialMcpOAuthError('limited', retryAfterMs ?? undefined)
  throw new OfficialMcpOAuthError(status >= 500 ? 'ambiguous' : 'rejected')
}

export async function exchangeCode(
  provider: OfficialMcpProvider,
  input: { clientId: string; redirectUri: string; code: string; verifier: string },
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<OfficialMcpGrant> {
  const body = await tokenRequest(
    provider,
    {
      grant_type: 'authorization_code',
      client_id: input.clientId,
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
      resource: provider.resource,
    },
    fetchImpl,
  )

  return withAccount(provider, body, grantOf(body, provider.scopes))
}

export async function refreshGrant(
  provider: OfficialMcpProvider,
  input: { clientId: string; grant: OfficialMcpGrant },
  fetchImpl: OAuthFetch = defaultFetch,
  now = Date.now(),
): Promise<OfficialMcpGrant> {
  if (!input.grant.refreshToken) throw new OfficialMcpOAuthError('invalid_grant')
  const body = await tokenRequest(
    provider,
    {
      grant_type: 'refresh_token',
      client_id: input.clientId,
      refresh_token: input.grant.refreshToken,
      resource: provider.resource,
    },
    fetchImpl,
  )

  return withAccount(provider, body, grantOf(body, input.grant.scopes, input.grant, now))
}

/** RFC 7009, best effort: a failure leaves the local deletion standing. */
export async function revokeGrant(
  provider: OfficialMcpProvider,
  input: { clientId: string; grant: OfficialMcpGrant },
  fetchImpl: OAuthFetch = defaultFetch,
): Promise<boolean> {
  const endpoint = provider.revoke

  if (!endpoint) return false
  const tokens: [string, string][] = input.grant.refreshToken
    ? [
        [input.grant.refreshToken, 'refresh_token'],
        [input.grant.accessToken, 'access_token'],
      ]
    : [[input.grant.accessToken, 'access_token']]
  let revoked = true

  for (const [token, hint] of tokens) {
    try {
      const { status } = await send(fetchImpl, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ token, token_type_hint: hint, client_id: input.clientId }),
      })

      if (status !== 200) revoked = false
    } catch {
      revoked = false
    }
  }

  return revoked
}

export { OfficialMcpOAuthError }
export type { OAuthFetch }
