import { createHash, randomBytes } from 'node:crypto'
import { resolve4 } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'

import { t3OAuthCallback } from '../t3-oauth-callback.ts'

export const MCP_DEVICE_LOGIN = false

export type Request = (
  url: string,
  body?: URLSearchParams | Record<string, unknown>,
  empty?: boolean,
  mcp?: { resource: string; access: string; session?: string },
) => Promise<Record<string, unknown>>

export function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid MCP authorization')
}

export function endpoint(raw: unknown, origin?: string) {
  requireValue(typeof raw === 'string' && raw.length <= 2048 && !/[\s\\?#]/u.test(raw))
  const url = URL.parse(raw)

  requireValue(
    url?.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      !isIP(url.hostname) &&
      url.hostname.includes('.') &&
      !/(\.local|\.localhost|\.)$/iu.test(url.hostname) &&
      (!origin || url.origin === origin),
  )

  return url
}

export function publicAddress(address: string) {
  if (isIP(address) !== 4) return false
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number)

  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  )
}

export const publicRequest: Request = async (raw, body, empty, mcp) => {
  requireValue(MCP_DEVICE_LOGIN)
  const url = endpoint(raw)

  if (mcp) requireValue(url.href === mcp.resource && body && !(body instanceof URLSearchParams))
  const signal = AbortSignal.timeout(8000)
  const addresses = await Promise.race([
    resolve4(url.hostname),
    new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(new Error('MCP timeout')), { once: true }),
    ),
  ])
  const [address] = addresses

  requireValue(address && addresses.every(publicAddress))
  const form = body instanceof URLSearchParams
  const data = form ? body.toString() : JSON.stringify(body)

  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('MCP request failed'))
    const req = request(
      {
        hostname: address,
        servername: url.hostname,
        path: url.pathname,
        agent: false,
        signal,
        method: body ? 'POST' : 'GET',
        headers: {
          Host: url.host,
          Accept: mcp ? 'application/json, text/event-stream' : 'application/json',
          ...(mcp && {
            Authorization: `Bearer ${mcp.access}`,
            'MCP-Protocol-Version': '2025-03-26',
          }),
          ...(mcp?.session && { 'MCP-Session-Id': mcp.session }),
          ...(body && {
            'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
            'Content-Length': Buffer.byteLength(data),
          }),
        },
      },
      (response) => {
        if (
          response.statusCode !== 200 &&
          response.statusCode !== 201 &&
          !(empty && response.statusCode === 202)
        ) {
          response.destroy()
          fail()

          return
        }
        const session = response.headers['mcp-session-id']

        if (mcp && session !== undefined) {
          if (
            typeof session !== 'string' ||
            !/^[\x21-\x7e]{1,512}$/u.test(session) ||
            (mcp.session && mcp.session !== session)
          ) {
            response.destroy()
            fail()

            return
          }
          mcp.session = session
        }
        let size = 0
        const chunks: Buffer[] = []

        response.on('error', fail)
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 65_536) {
            response.destroy()
            fail()
          } else chunks.push(chunk)
        })
        response.on('end', () => {
          try {
            if (empty) return resolve({})
            const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

            requireValue(value && typeof value === 'object' && !Array.isArray(value))
            resolve(value as Record<string, unknown>)
          } catch {
            fail()
          }
        })
      },
    )

    req.on('error', fail)
    req.end(data)
  })
}

export async function discovery(input: string, send: Request) {
  const { origin } = endpoint(input)
  const resource = await send(`${origin}/.well-known/oauth-protected-resource`)
  const target = endpoint(resource.resource, origin)
  const issuers = resource.authorization_servers

  requireValue(Array.isArray(issuers) && issuers.length === 1 && issuers[0] === origin)
  const meta = await send(`${origin}/.well-known/oauth-authorization-server`)
  const supports = (name: string, value: string) =>
    Array.isArray(meta[name]) && meta[name].includes(value)

  requireValue(
    meta.issuer === origin &&
      meta.authorization_response_iss_parameter_supported === true &&
      supports('token_endpoint_auth_methods_supported', 'none') &&
      supports('response_types_supported', 'code') &&
      supports('grant_types_supported', 'authorization_code') &&
      supports('grant_types_supported', 'refresh_token') &&
      supports('code_challenge_methods_supported', 'S256'),
  )
  const scopes = resource.scopes_supported

  requireValue(
    Array.isArray(scopes) &&
      scopes.length > 0 &&
      scopes.length <= 100 &&
      scopes.every((s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9:._-]{1,128}$/u.test(s)) &&
      new Set(scopes).size === scopes.length,
  )

  return {
    issuer: origin,
    resource: target.href,
    scopes: scopes as string[],
    authorize: endpoint(meta.authorization_endpoint, origin).href,
    token: endpoint(meta.token_endpoint, origin).href,
    register: endpoint(meta.registration_endpoint, origin).href,
    revoke: endpoint(meta.revocation_endpoint, origin).href,
  }
}

export type Provider = Awaited<ReturnType<typeof discovery>>

export async function exchange(
  provider: Provider,
  scopes: string[],
  send: Request,
  open: (url: string) => Promise<void>,
  current: () => Promise<void>,
  signal: AbortSignal,
) {
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const callback = await t3OAuthCallback(
    state,
    provider.issuer,
    180_000,
    `/${randomBytes(24).toString('hex')}`,
  )

  signal.addEventListener('abort', callback.close, { once: true })
  try {
    signal.throwIfAborted()
    const registration = await send(provider.register, {
      client_name: 'Mexerica',
      token_endpoint_auth_method: 'none',
      redirect_uris: [callback.redirectUri],
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
    })
    const clientId = registration.client_id

    requireValue(
      typeof clientId === 'string' &&
        /^[\x21-\x7e]{1,512}$/u.test(clientId) &&
        !('client_secret' in registration) &&
        registration.token_endpoint_auth_method === 'none',
    )
    const page = new URL(provider.authorize)

    page.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: callback.redirectUri,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      resource: provider.resource,
      scope: scopes.join(' '),
      prompt: 'consent',
    }).toString()
    await current()
    await open(page.href)
    const code = await callback.code

    await current()
    const issued = Date.now()
    const response = await send(
      provider.token,
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: clientId,
        redirect_uri: callback.redirectUri,
        resource: provider.resource,
      }),
    )

    return { clientId, response, issued }
  } finally {
    signal.removeEventListener('abort', callback.close)
    callback.close()
  }
}

export function validate(response: Record<string, unknown>, scopes: string[], now: number) {
  const {
    expires_in: ttl,
    token_type: type,
    scope,
    access_token: access,
    refresh_token: refresh,
  } = response

  requireValue(
    typeof ttl === 'number' &&
      Number.isInteger(ttl) &&
      ttl > 0 &&
      ttl <= 900 &&
      typeof type === 'string' &&
      type.toLowerCase() === 'bearer' &&
      typeof access === 'string' &&
      /^[\x21-\x7e]{1,8192}$/u.test(access) &&
      typeof refresh === 'string' &&
      /^[\x21-\x7e]{1,8192}$/u.test(refresh) &&
      refresh !== access &&
      typeof scope === 'string' &&
      scope.split(' ').length === scopes.length &&
      scopes.every((s) => scope.split(' ').includes(s)),
  )

  return { access, refresh, expiresAt: now + ttl * 1000 }
}
