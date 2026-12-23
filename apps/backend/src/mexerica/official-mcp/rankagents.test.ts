import { describe, expect, test } from 'bun:test'

import { retryAfterMs } from './http'
import { clientKnown, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import tools from './rankagents-tools.json'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.rankagents

/** What rankagents.app published on 2026-12-22, word for word. */
const published = {
  resource: {
    resource: 'https://rankagents.app/mcp/read',
    authorization_servers: ['https://rankagents.app'],
    scopes_supported: ['public:read'],
    bearer_methods_supported: ['header'],
  },
  server: {
    issuer: 'https://rankagents.app',
    authorization_endpoint: 'https://rankagents.app/oauth/authorize',
    token_endpoint: 'https://rankagents.app/oauth/token',
    registration_endpoint: 'https://rankagents.app/oauth/register',
    revocation_endpoint: 'https://rankagents.app/oauth/revoke',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['catalog:read', 'catalog:write', 'public:read'],
    authorization_response_iss_parameter_supported: true,
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) =>
    Response.json(
      url === 'https://rankagents.app/.well-known/oauth-protected-resource/mcp/read'
        ? published.resource
        : server,
    )) as OAuthFetch

describe('Rank Agents provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test("asks for the public scope only, never the editor's", () => {
    expect(provider.scopes).toEqual(['public:read'])
  })

  test('the reviewed tools are exactly the four that may be called', () => {
    expect(tools.map(({ name }) => name)).toEqual([...provider.readTools])
    const body = (name: string) =>
      new TextEncoder().encode(
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } }),
      )

    for (const { name } of tools) expect(checkBody(provider, body(name)).allowed).toBe(true)
    expect(checkBody(provider, body('catalog_write')).allowed).toBe(false)
  })

  test('only an explicit invalid_client means the client is gone', async () => {
    const client = { clientId: 'c', redirectUri: 'https://api.example.test/cb' }
    const answers = (status: number, body: object) =>
      clientKnown(provider, client, (async () => Response.json(body, { status })) as OAuthFetch)

    expect(await answers(400, { error: 'invalid_client' })).toBe(false)
    expect(await answers(400, { error: 'invalid_request' })).toBe(true)
    expect(await answers(429, { error: 'Too many requests' })).toBe(true)
    expect(
      await clientKnown(provider, client, (async () => {
        throw new Error('offline')
      }) as OAuthFetch),
    ).toBe(true)
  })

  test('Retry-After is read in seconds or as a date', () => {
    const wait = (value?: string) =>
      retryAfterMs(new Headers(value === undefined ? {} : { 'retry-after': value }), 0)

    expect(wait('22')).toBe(22_000)
    expect(wait('Thu, 01 Jan 1970 00:00:05 GMT')).toBe(5000)
    expect(wait('soon')).toBeNull()
    expect(wait()).toBeNull()
  })
})
