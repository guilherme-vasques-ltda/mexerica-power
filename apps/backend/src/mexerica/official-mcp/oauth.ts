import { createHash, randomBytes } from 'node:crypto'

import { grantOf, withAccount } from './grant-response'
import { OfficialMcpOAuthError, defaultFetch, send } from './http'
import { accepted, revokeGrant } from './revoke'
import { sheetsClient, sheetsProviders, validSheetsScopes } from './providers-sheets'
import { sha256 } from './store'

import type { OAuthFetch } from './http'
import type { OfficialMcpProvider } from './providers'
import type { OfficialMcpGrant } from './store'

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
  if (provider.id === 'googlesheets') {
    const { status, body } = await send(fetchImpl, provider.authorizationServerMetadata)

    if (
      status !== 200 ||
      !body ||
      provider.resource !== sheetsProviders.googlesheets.resource ||
      body.issuer !== provider.issuer ||
      body.authorization_endpoint !== provider.authorize ||
      body.token_endpoint !== provider.token ||
      body.revocation_endpoint !== provider.revoke ||
      !includes(body, 'code_challenge_methods_supported', 'S256') ||
      !includes(body, 'response_types_supported', 'code') ||
      !includes(body, 'token_endpoint_auth_methods_supported', 'client_secret_post')
    )
      throw new OfficialMcpOAuthError('metadata')

    return
  }
  if (!provider.protectedResourceMetadata || !provider.register)
    throw new OfficialMcpOAuthError('metadata')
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
  if (!provider.register) throw new OfficialMcpOAuthError('metadata')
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
  if (provider.id === 'googlesheets') {
    url.searchParams.set('access_type', 'offline')
    url.searchParams.set('prompt', 'consent select_account')
    url.searchParams.set('include_granted_scopes', 'false')
  } else url.searchParams.set('resource', provider.resource)
  if (provider.scopes.length) url.searchParams.set('scope', provider.scopes.join(' '))

  return url.href
}

const form = (values: Record<string, string>) => new URLSearchParams(values).toString()

async function tokenRequest(
  provider: OfficialMcpProvider,
  values: Record<string, string>,
  fetchImpl: OAuthFetch,
): Promise<Record<string, unknown> | null> {
  if (provider.id === 'googlesheets') {
    const client = sheetsClient()

    if (
      !client ||
      client.clientId !== values.client_id ||
      provider.token !== sheetsProviders.googlesheets.token
    )
      throw new OfficialMcpOAuthError('invalid_client')
    delete values.resource
    values.client_secret = client.clientSecret
  }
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

  const grant = await accepted(provider, input.clientId, body, fetchImpl, () =>
    withAccount(
      provider,
      body,
      grantOf(body, provider.scopes, undefined, undefined, provider.exactGrant),
    ),
  )

  if (provider.id !== 'googlesheets') return grant
  if (!validSheetsScopes(grant.scopes) || !grant.refreshToken || !grant.expiresAt)
    throw OfficialMcpOAuthError.overreach(grant)
  const identity = await send(fetchImpl, 'https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${grant.accessToken}` },
  })
  const subject = identity.body?.sub

  if (identity.status !== 200 || typeof subject !== 'string' || !subject || subject.length > 255)
    throw OfficialMcpOAuthError.overreach(grant)

  return { ...grant, account: sha256(`googlesheets:${subject}`) }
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

  const grant = await accepted(provider, input.clientId, body, fetchImpl, () =>
    withAccount(
      provider,
      body,
      grantOf(body, input.grant.scopes, input.grant, now, provider.exactGrant),
    ),
  )

  if (provider.id !== 'googlesheets') return grant
  if (!validSheetsScopes(grant.scopes) || !grant.expiresAt)
    throw OfficialMcpOAuthError.overreach(grant)

  return { ...grant, account: input.grant.account }
}

export { OfficialMcpOAuthError, grantOf, revokeGrant }
export type { OAuthFetch }
