import { describe, expect, test } from 'bun:test'

import { exchangeCode, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.neon

/** What mcp.neon.tech published on 2026-12-24, less the fields not read here. */
const published = {
  resource: {
    resource: 'https://mcp.neon.tech/mcp',
    authorization_servers: ['https://mcp.neon.tech'],
    bearer_methods_supported: ['header'],
  },
  server: {
    issuer: 'https://mcp.neon.tech',
    authorization_endpoint: 'https://mcp.neon.tech/api/authorize',
    token_endpoint: 'https://mcp.neon.tech/api/token',
    registration_endpoint: 'https://mcp.neon.tech/api/register',
    revocation_endpoint: 'https://mcp.neon.tech/api/revoke',
    client_id_metadata_document_supported: true,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: [
      'client_secret_post',
      'client_secret_basic',
      'none',
      'private_key_jwt',
    ],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    scopes_supported: ['read', 'write'],
  },
}
const serving = (server: object) =>
  (async (url: string) =>
    Response.json(
      url === provider.protectedResourceMetadata ? published.resource : server,
    )) as OAuthFetch

const call = (name: string) =>
  new TextEncoder().encode(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } }),
  )

describe('Neon provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving(published.server))
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks to read only, and an answer that also grants writing is refused', async () => {
    expect(provider.scopes).toEqual(['read'])
    const granting = (scope: string) =>
      exchangeCode(
        provider,
        {
          clientId: 'c',
          redirectUri: 'https://api.example.test/cb',
          code: 'code',
          verifier: 'v'.repeat(43),
        },
        (async () =>
          Response.json({
            access_token: 'at',
            refresh_token: 'rt',
            token_type: 'Bearer',
            expires_in: 3600,
            scope,
          })) as OAuthFetch,
      )

    expect((await granting('read')).scopes).toEqual(['read'])
    await expect(granting('read write')).rejects.toBeDefined()
    await expect(granting('*')).rejects.toBeDefined()
  })

  test("only the branch listing may be called, whatever else Neon's list carries", () => {
    expect(checkBody(provider, call('list_branches')).allowed).toBe(true)
    for (const name of [
      'list_projects',
      'describe_project',
      'list_credentials',
      'list_postgres_roles',
      'list_postgres_databases',
      'get_connection_string',
      'get_database_tables',
      'describe_table_schema',
      'run_sql',
      'create_branch',
      'delete_branch',
      'send_feedback',
      'LIST_BRANCHES',
    ])
      expect(checkBody(provider, call(name)).allowed).toBe(false)
  })
})
