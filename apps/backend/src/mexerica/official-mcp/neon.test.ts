import { describe, expect, test } from 'bun:test'

import { neonCardLine } from './neon-card'
import { NEON_TOOLS, neonPlan } from './neon-tools'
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

  test('asks to read and write, and an answer that grants more is refused', async () => {
    expect(provider.scopes).toEqual(['read', 'write'])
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
    expect((await granting('read write')).scopes).toEqual(['read', 'write'])
    await expect(granting('read write admin')).rejects.toBeDefined()
    await expect(granting('*')).rejects.toBeDefined()
  })

  test('only what is classified may be called, and never what leaves the project', () => {
    for (const name of ['list_branches', 'run_sql', 'create_branch', 'delete_branch'])
      expect(checkBody(provider, call(name)).allowed).toBe(true)
    for (const name of [
      'list_projects',
      'create_project',
      'delete_project',
      'call_api',
      'fetch',
      'search',
      'set_organization_spending_limit',
      'LIST_BRANCHES',
    ])
      expect(checkBody(provider, call(name)).allowed).toBe(false)
    expect(NEON_TOOLS.size).toBe(132)
  })

  test('SQL that only reads runs in read-only mode; any other asks first', () => {
    const reads = { effects: ['read'], narrowed: { readonly: 'true' } }

    for (const sql of [
      'select * from t',
      '-- why\n/* x */ SELECT 1',
      'with a as (select 1) select * from a',
      'show search_path',
    ])
      expect(neonPlan('run_sql', { sql })).toEqual(reads as never)
    for (const sql of [
      'drop table t',
      'select 1; commit; drop table t',
      'with a as (delete from t returning *) select * from a',
      'select * into copy from t',
      '/* select */ update t set a = 1',
      'explain analyze delete from t',
      '',
      undefined,
    ])
      expect(neonPlan('run_sql', { sql })?.card).toBe('change')
    const sql = 'delete from t'

    expect(neonPlan('explain_sql_statement', { sql, analyze: false })).toEqual(reads as never)
    expect(neonPlan('explain_sql_statement', { sql, analyze: true })?.card).toBe('change')
    expect(neonPlan('explain_sql_statement', { sql: `${sql}; commit; drop table t` })?.card).toBe(
      'change',
    )
    expect(neonPlan('explain_sql_statement', { sql, analyze: 'true' })?.card).toBe('change')
  })

  test('whatever answers with a password asks first, also when it creates it', () => {
    for (const name of [
      'get_connection_string',
      'get_realtime_secret',
      'create_postgres_role',
      'create_credential',
      'create_auth_oauth_client',
    ])
      expect(neonPlan(name, {})?.card).toBe('secret')
    expect(neonPlan('create_branch', {})?.card).toBeUndefined()
  })

  test('the card shows the whole call, less secrets, with nothing hidden in it', () => {
    const line = neonCardLine('en', {
      kind: 'change',
      project: 'p-1',
      name: 'update_auth_oauth_provider',
      args: { project_id: 'p-1', client_secret: 'hush', options: { password: 'x', on: true } },
    })

    expect(line).toBe(
      'Change or delete in the Neon project p-1: Update auth oauth provider · client_secret: ••• · options: {password: •••, on: true}',
    )
    expect(
      neonCardLine('en', {
        kind: 'change',
        project: 'p-1',
        name: 'run_sql',
        args: { sql: 'drop\u202e table\u200b t' },
      }),
    ).toContain('drop� table� t')
  })
})
