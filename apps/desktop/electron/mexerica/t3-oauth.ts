// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash, randomBytes } from 'node:crypto'

import { shell } from 'electron'

import { t3OAuthCallback } from './t3-oauth-callback.ts'

const MAX_RESPONSE_BYTES = 65_536
let authorizing = false

/** Only official Connect environment endpoints, never arbitrary MCP servers. */
export function t3OAuthEndpoint(endpoint: string): URL {
  const url = new URL(endpoint)

  if (
    endpoint !== url.href ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.t3coderelay\.com$/.test(url.hostname) ||
    url.pathname !== '/mcp' ||
    url.search ||
    url.hash ||
    endpoint.includes('?') ||
    endpoint.includes('#')
  ) {
    throw new Error('Use an official HTTPS T3 Connect MCP endpoint.')
  }

  return url
}

async function json(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  // Reject every redirect, including same-origin ones: POST bodies contain PKCE material.
  const response = await fetch(url, {
    ...init,
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(15_000),
  })

  if (!response.ok || response.redirected || !response.body)
    throw new Error('T3 authorization request failed.')
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>
  const chunks: Uint8Array[] = []
  let length = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      length += value.length
      if (length > MAX_RESPONSE_BYTES) throw new Error('Invalid T3 authorization response.')
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid T3 authorization response.')

  return value as Record<string, unknown>
}

function supports(metadata: Record<string, unknown>, key: string, value: string) {
  return Array.isArray(metadata[key]) && metadata[key].includes(value)
}

async function discover(resource: URL) {
  const origin = resource.origin
  const protectedResource = await json(`${origin}/.well-known/oauth-protected-resource/mcp`)

  if (
    protectedResource.resource !== resource.href ||
    !Array.isArray(protectedResource.authorization_servers) ||
    protectedResource.authorization_servers.length !== 1 ||
    protectedResource.authorization_servers[0] !== origin
  ) {
    throw new Error('Untrusted T3 authorization metadata.')
  }
  const metadata = await json(`${origin}/.well-known/oauth-authorization-server`)
  const authorize = `${origin}/oauth/mcp/authorize`
  const token = `${origin}/oauth/mcp/token`
  const register = `${origin}/oauth/mcp/register`

  if (
    metadata.issuer !== origin ||
    metadata.authorization_endpoint !== authorize ||
    metadata.token_endpoint !== token ||
    metadata.registration_endpoint !== register ||
    !supports(metadata, 'code_challenge_methods_supported', 'S256') ||
    !supports(metadata, 'response_types_supported', 'code') ||
    !supports(metadata, 'grant_types_supported', 'authorization_code') ||
    !supports(metadata, 'token_endpoint_auth_methods_supported', 'none') ||
    metadata.authorization_response_iss_parameter_supported !== true
  ) {
    throw new Error('Unsupported or untrusted T3 authorization metadata.')
  }

  return { authorize, token, register }
}

/** Main process only. The caller must send the returned bearer directly to the backend. */
export async function t3Authorize(endpoint: string): Promise<string> {
  if (authorizing) throw new Error('T3 authorization is already in progress.')
  authorizing = true
  let callback: Awaited<ReturnType<typeof t3OAuthCallback>> | undefined

  try {
    const resource = t3OAuthEndpoint(endpoint)
    const metadata = await discover(resource)
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(32).toString('base64url')

    callback = await t3OAuthCallback(state, resource.origin)
    const registration = await json(metadata.register, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Mexerica',
        redirect_uris: [callback.redirectUri],
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    })
    const clientId = registration.client_id

    if (
      typeof clientId !== 'string' ||
      !clientId ||
      clientId.length > 10_240 ||
      registration.token_endpoint_auth_method !== 'none'
    )
      throw new Error('Invalid T3 client registration.')
    const authorize = new URL(metadata.authorize)

    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callback.redirectUri,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: resource.href,
    }).toString()
    await shell.openExternal(authorize.href)
    const code = await callback.code
    const tokens = await json(metadata.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: verifier,
        redirect_uri: callback.redirectUri,
        resource: resource.href,
      }).toString(),
    })

    if (
      typeof tokens.access_token !== 'string' ||
      !/^[A-Za-z0-9\-._~+/]+=*$/.test(tokens.access_token) ||
      tokens.access_token.length > 16_384 ||
      typeof tokens.token_type !== 'string' ||
      tokens.token_type.toLowerCase() !== 'bearer'
    )
      throw new Error('Invalid T3 bearer response.')

    return tokens.access_token
  } catch {
    // Never propagate provider responses, URLs, codes, tokens, or fetch error causes to logs/IPC.
    throw new Error('T3 authorization failed or expired. Please try again.')
  } finally {
    callback?.close()
    authorizing = false
  }
}
