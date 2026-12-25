import { describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { providerAvailable } from './availability'
import { confluencePage, samePage } from './confluence-links'
import { grantOf, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.confluence
const ISSUER = 'https://auth.atlassian.com/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'

/** What mcp.atlassian.com and auth.atlassian.com published on 2026-12-24, only the fields read here. */
const published = {
  resource: {
    resource: 'https://mcp.atlassian.com/v2/mcp',
    authorization_servers: [ISSUER],
    bearer_methods_supported: ['header'],
  },
  server: {
    issuer: ISSUER,
    authorization_endpoint: 'https://auth.atlassian.com/authorize',
    token_endpoint: 'https://auth.atlassian.com/oauth/token',
    registration_endpoint: `${ISSUER}/dcr/register`,
    revocation_endpoint: 'https://auth.atlassian.com/oauth/revoke',
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: ['authorization_code', 'client_credentials', 'refresh_token'],
    response_types_supported: ['code', 'token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) => {
    if (url === 'https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp')
      return Response.json(published.resource)

    return url ===
      'https://auth.atlassian.com/.well-known/oauth-authorization-server/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'
      ? Response.json(server)
      : Response.json({}, { status: 404 })
  }) as OAuthFetch

const allowed = (name: string) =>
  checkBody(
    provider,
    new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } }),
    ),
  ).allowed

describe('Confluence provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks only to read Confluence, and refuses a grant with anything more', () => {
    const granted = (scope: string) =>
      grantOf({ access_token: 'a', token_type: 'Bearer', scope }, provider.scopes)

    expect(provider.scopes).toEqual(['read:confluence:agent-interface', 'offline_access'])
    expect(granted('read:confluence:agent-interface').scopes).toEqual([
      'read:confluence:agent-interface',
    ])
    for (const extra of [
      'write:confluence:agent-interface',
      'search:confluence:agent-interface',
      'read:jira:agent-interface',
      'search:rovo:agent-interface',
      'read:trello:agent-interface',
    ])
      expect(() => granted(`read:confluence:agent-interface ${extra}`)).toThrow()
  })

  test('only the page reader may be called; search, Jira, writing and runners are refused', () => {
    expect(allowed('getConfluenceContent')).toBe(true)
    for (const name of [
      'searchConfluence',
      'search',
      'searchAtlassian',
      'discover',
      'executeRead',
      'executeWrite',
      'executeDestructive',
      'getAccessibleAtlassianResources',
      'listConfluenceSpaces',
      'listConfluenceContent',
      'createConfluenceContent',
      'updateConfluenceContent',
      'getJiraIssue',
      'getGraphContext',
      'getConfluenceSomethingNew',
    ])
      expect(allowed(name)).toBe(false)
  })

  test('is offered by default, and left out by a list without it or by the common switch', () => {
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
      expect(providerAvailable(provider, { ...settings, providers: [], enabled: false })).toBe(
        false,
      )
      expect(providerAvailable(provider, { ...settings, providers: ['conty'] })).toBe(false)
      expect(providerAvailable(provider, { ...settings, providers: ['confluence'] })).toBe(true)
    } finally {
      config.agent.publicBackendUrl = publicUrl
    }
  })
})

describe('Confluence page links', () => {
  const page = { site: 'acme.atlassian.net', space: 'DOCS', id: '123456' }

  test('a full link names the site, the space and the page', () => {
    for (const link of [
      'https://acme.atlassian.net/wiki/spaces/DOCS/pages/123456/Plano+de+2027',
      'https://acme.atlassian.net/wiki/spaces/DOCS/pages/123456',
      'https://ACME.atlassian.net/wiki/spaces/DOCS/pages/edit-v2/123456?draft=1#Top',
    ])
      expect(confluencePage(link)).toEqual(page)
    expect(confluencePage('https://acme.atlassian.net/wiki/spaces/%7E71a2/pages/9/Eu')?.space).toBe(
      '~71a2',
    )
  })

  test('anything else names no page', () => {
    for (const link of [
      'http://acme.atlassian.net/wiki/spaces/DOCS/pages/123456',
      'https://acme.atlassian.net.evil.example/wiki/spaces/DOCS/pages/123456',
      'https://user@acme.atlassian.net/wiki/spaces/DOCS/pages/123456',
      'https://acme.atlassian.net:8443/wiki/spaces/DOCS/pages/123456',
      'https://atlassian.net/wiki/spaces/DOCS/pages/123456',
      'https://docs.acme.example/wiki/spaces/DOCS/pages/123456',
      'https://acme.atlassian.net/wiki/x/4_sXAQ',
      'https://acme.atlassian.net/wiki/spaces/DOCS/overview',
      'https://acme.atlassian.net/wiki/spaces/DOCS/blog/2026/12/24/123456/Post',
      'https://acme.atlassian.net/wiki/spaces/DOCS/whiteboard/123456',
      'https://acme.atlassian.net/wiki/search?text=pages/123456',
      'https://acme.atlassian.net/browse/PROJ-1',
      '123456',
    ])
      expect(confluencePage(link)).toBeNull()
  })

  test('another site, space or page is another page', () => {
    expect(samePage(page, { ...page, space: 'docs' })).toBe(true)
    for (const other of [{ site: 'b.atlassian.net' }, { space: 'RH' }, { id: '1' }])
      expect(samePage(page, { ...page, ...other })).toBe(false)
  })
})
