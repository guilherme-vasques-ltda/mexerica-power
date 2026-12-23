import { describe, expect, test } from 'bun:test'

import { providerAvailable, redirectUriFor } from './availability'
import { verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.bling

/** What mcp.bling.com.br published on 2026-12-22, word for word. */
const published = {
  resource: {
    resource: 'https://mcp.bling.com.br/mcp',
    authorization_servers: ['https://mcp.bling.com.br'],
    scopes_supported: ['bling:read', 'bling:write'],
    bearer_methods_supported: ['header'],
  },
  server: {
    issuer: 'https://mcp.bling.com.br',
    authorization_endpoint: 'https://mcp.bling.com.br/authorize',
    token_endpoint: 'https://mcp.bling.com.br/token',
    registration_endpoint: 'https://mcp.bling.com.br/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['bling:read', 'bling:write'],
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) =>
    Response.json(
      url === 'https://mcp.bling.com.br/.well-known/oauth-protected-resource'
        ? published.resource
        : server,
    )) as OAuthFetch

/** Every tool of developer.bling.com.br/mcp-server that creates, changes, sends or generates. */
const WRITES = [
  'createProduct',
  'patchProduct',
  'createProductCategory',
  'createProductGroup',
  'createContact',
  'createProposal',
  'createSalesOrder',
  'updateSalesOrderStatus',
  'manageSalesOrderAccounts',
  'manageSalesOrderStock',
  'generateSalesOrderNfe',
  'authorizeNfe',
  'createAccountPayable',
  'createAccountReceivable',
  'createStock',
  'createPurchaseOrder',
  'updatePurchaseOrderStatus',
  'managePurchaseOrderAccounts',
  'managePurchaseOrderStock',
  'createProductSupplier',
]
const allowed = (name: string) =>
  checkBody(
    provider,
    new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } }),
    ),
  ).allowed

describe('Bling provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks to read only and returns to the computer that started the sign-in', () => {
    expect(provider.scopes).toEqual(['bling:read'])
    expect(redirectUriFor(provider, 50_123)).toBe('http://127.0.0.1:50123/callback')
    expect(() => redirectUriFor(provider)).toThrow()
  })

  test('runs what lists or opens a record and nothing that writes, sends or is not known', () => {
    for (const name of provider.readTools) {
      expect(name).toMatch(/^(?:list|get)[A-Z]/u)
      expect(allowed(name)).toBe(true)
    }
    for (const name of [...WRITES, 'deleteProduct', 'LISTPRODUCTS', ''])
      expect(allowed(name)).toBe(false)
  })

  test('is not offered where its switch or the official connectors are off', () => {
    const settings = { enabled: true, bling: true, providers: [] } as unknown as Parameters<
      typeof providerAvailable
    >[1]

    expect(providerAvailable(provider, { ...settings!, bling: false })).toBe(false)
    expect(providerAvailable(provider, { ...settings!, enabled: false })).toBe(false)
  })
})
