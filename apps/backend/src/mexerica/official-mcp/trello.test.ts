import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { providerAvailable } from './availability'
import { grantOf, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.trello
const ISSUER = 'https://auth.atlassian.com/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'

/** What mcp.trello.com and auth.atlassian.com published on 2026-12-24, word for word. */
const published = {
  resource: {
    resource: 'https://mcp.trello.com/v1',
    authorization_servers: [ISSUER],
    bearer_methods_supported: ['header'],
    scopes_supported: [
      'offline_access',
      'read:me',
      'read:account',
      'read:board:trello',
      'write:board:trello',
      'read:organization:trello',
      'write:organization:trello',
      'read:member:trello',
      'read:member.inbox:trello',
      'write:member.inbox:trello',
      'read:member.planner:trello',
      'write:member.planner:trello',
    ],
    resource_documentation: 'https://www.atlassian.com/platform/remote-mcp-server',
  },
  server: {
    authorization_endpoint: 'https://auth.atlassian.com/authorize',
    client_id_metadata_document_supported: true,
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: [
      'authorization_code',
      'client_credentials',
      'refresh_token',
      'urn:ietf:params:oauth:grant-type:token-revoke',
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    issuer: ISSUER,
    jwks_uri: 'https://auth.atlassian.com/.well-known/jwks.json',
    pushed_authorization_request_endpoint: 'https://auth.atlassian.com/oauth/par',
    registration_endpoint: `${ISSUER}/dcr/register`,
    response_types_supported: ['code', 'token'],
    revocation_endpoint: 'https://auth.atlassian.com/oauth/revoke',
    token_endpoint: 'https://auth.atlassian.com/oauth/token',
    token_endpoint_auth_methods_supported: [
      'none',
      'client_secret_post',
      'client_secret_basic',
      'private_key_jwt',
    ],
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) => {
    if (url === 'https://mcp.trello.com/.well-known/oauth-protected-resource/v1')
      return Response.json(published.resource)

    return url ===
      'https://auth.atlassian.com/.well-known/oauth-authorization-server/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'
      ? Response.json(server)
      : Response.json({}, { status: 404 })
  }) as OAuthFetch

const checked = (params: unknown) =>
  checkBody(
    provider,
    new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
    ),
  )

describe('Trello provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks for every scope Trello publishes and refuses one it does not', () => {
    const token = { access_token: 'at', token_type: 'Bearer', expires_in: 3600 }

    expect([...provider.scopes]).toEqual(published.resource.scopes_supported)
    expect(grantOf({ ...token, scope: 'read:board:trello' }, provider.scopes).scopes).toEqual([
      'read:board:trello',
    ])
    expect(() =>
      grantOf({ ...token, scope: 'read:board:trello delete:board:trello' }, provider.scopes),
    ).toThrow()
  })

  test('tells reading from writing, and refuses a tool it does not know', () => {
    for (const area of ['Board', 'Card', 'Checklist', 'Inbox', 'List', 'Planner']) {
      expect(checked({ name: `trelloRead${area}` })).toEqual({ allowed: true, calls: 1 })
      expect(checked({ name: `trelloWrite${area}` })).toEqual({
        allowed: true,
        calls: 1,
        writes: true,
      })
    }
    for (const name of ['trelloReadMember', 'trelloReadWorkspace', 'trelloSearch'])
      expect(checked({ name })).toEqual({ allowed: true, calls: 1 })
    for (const name of [
      'trelloDeleteBoard',
      'trelloWriteSomethingNew',
      'trellowritecard',
      '',
      null,
    ])
      expect(checked({ name }).allowed).toBe(false)
  })

  test('a batch with one write counts as writing, and an unknown tool refuses it whole', () => {
    const batch = (...names: string[]) =>
      checkBody(
        provider,
        new TextEncoder().encode(
          JSON.stringify(
            names.map((name, id) => ({
              jsonrpc: '2.0',
              id,
              method: 'tools/call',
              params: { name },
            })),
          ),
        ),
      )

    expect(batch('trelloWriteCard', 'trelloReadCard')).toEqual({
      allowed: true,
      calls: 2,
      writes: true,
    })
    expect(batch('trelloReadCard', 'trelloDeleteBoard').allowed).toBe(false)
  })

  test('is offered by default, and left out of a list that does not name it', () => {
    const publicUrl = config.agent.publicBackendUrl
    const settings = {
      ...config.mexericaOfficialMcp,
      enabled: true,
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }

    config.agent.publicBackendUrl = 'https://api.example.test'
    try {
      expect(providerAvailable(provider, { ...settings, providers: [] })).toBe(true)
      expect(providerAvailable(provider, { ...settings, providers: ['conty'] })).toBe(false)
      expect(providerAvailable(provider, { ...settings, providers: ['trello'] })).toBe(true)
      expect(
        providerAvailable(provider, { ...settings, enabled: false, providers: ['trello'] }),
      ).toBe(false)
    } finally {
      config.agent.publicBackendUrl = publicUrl
    }
  })
})
