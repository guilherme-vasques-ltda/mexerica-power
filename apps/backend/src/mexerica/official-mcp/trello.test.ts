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

const allowed = (params: unknown) =>
  checkBody(
    provider,
    new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
    ),
  ).allowed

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

  test('asks to read boards only, with scopes Trello publishes', () => {
    expect(provider.scopes).toEqual(['read:board:trello', 'offline_access'])
    for (const scope of provider.scopes)
      expect(published.resource.scopes_supported).toContain(scope)
  })

  test('refuses a grant wider than asked', () => {
    const token = { access_token: 'at', token_type: 'Bearer', expires_in: 3600 }

    expect(grantOf({ ...token, scope: 'read:board:trello' }, provider.scopes).scopes).toEqual([
      'read:board:trello',
    ])
    expect(() =>
      grantOf({ ...token, scope: 'read:board:trello write:board:trello' }, provider.scopes),
    ).toThrow()
  })

  test('lists boards and runs no other operation of the same tool', () => {
    for (const action of ['list', 'list_by_workspace'])
      expect(allowed({ name: 'trelloReadBoard', arguments: { action } })).toBe(true)
    for (const args of [
      { action: 'get' },
      { action: 'list_labels' },
      { action: 'create' },
      { action: 'LIST' },
      { action: ['list'] },
      {},
      undefined,
    ])
      expect(allowed({ name: 'trelloReadBoard', arguments: args })).toBe(false)
  })

  test('refuses writing, search, members, Inbox, Planner and tools it does not know', () => {
    for (const name of [
      'trelloWriteBoard',
      'trelloWriteList',
      'trelloWriteCard',
      'trelloWriteChecklist',
      'trelloWriteInbox',
      'trelloWritePlanner',
      'trelloSearch',
      'trelloReadMember',
      'trelloReadInbox',
      'trelloReadPlanner',
      'trelloReadList',
      'trelloReadCard',
      'trelloReadSomethingNew',
    ])
      expect(allowed({ name, arguments: { action: 'list' } })).toBe(false)
  })

  test('is offered only where the server names it', () => {
    const publicUrl = config.agent.publicBackendUrl
    const settings = {
      ...config.mexericaOfficialMcp,
      enabled: true,
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }

    config.agent.publicBackendUrl = 'https://api.example.test'
    try {
      expect(providerAvailable(provider, { ...settings, providers: [] })).toBe(false)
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
