import { describe, expect, test } from 'bun:test'

import { authorizeUrl, grantOf, registerClient, verifyProvider } from './oauth'
import { checkBody } from './policy'
import { OFFICIAL_MCP_PROVIDERS, OFFICIAL_MCP_PROVIDER_IDS } from './providers'

import type { OAuthFetch } from './oauth'

const provider = OFFICIAL_MCP_PROVIDERS.clerk
const SCOPES = 'user:org:read applications:read offline_access'

/** What Clerk published on 2026-12-23, less the fields the sign-in does not read. */
const published = {
  resource: {
    resource: 'https://mcp.clerk.com/mcp',
    authorization_servers: ['https://clerk.clerk.com'],
    bearer_methods_supported: ['header'],
    scopes_supported: [
      'user:org:read',
      'applications:read',
      'applications:manage',
      'users:read',
      'users:manage',
      'application_logs:read',
      'organizations:read',
      'application_domains:read',
      'application_domains:manage',
      'support_tickets:manage',
      'emails:read',
      'emails:send',
    ],
  },
  server: {
    issuer: 'https://clerk.clerk.com',
    authorization_endpoint: 'https://clerk.clerk.com/oauth/authorize',
    token_endpoint: 'https://clerk.clerk.com/oauth/token',
    revocation_endpoint: 'https://clerk.clerk.com/oauth/token/revoke',
    registration_endpoint: 'https://clerk.clerk.com/oauth/register',
    response_types_supported: ['code'],
    grant_types_supported: [
      'authorization_code',
      'refresh_token',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    token_endpoint_auth_methods_supported: [
      'client_secret_basic',
      'none',
      'client_secret_post',
      'private_key_jwt',
    ],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  },
}
const serving = (server: object = published.server) =>
  (async (url: string) =>
    Response.json(
      url === 'https://mcp.clerk.com/.well-known/oauth-protected-resource/mcp'
        ? published.resource
        : server,
    )) as OAuthFetch

/** Every other tool the server listed on 2026-12-23, whether it reads or writes. */
const REFUSED = [
  'clerk_sdk_snippet',
  'list_clerk_sdk_snippets',
  'create_browser_session',
  'submit_feedback',
  'get_application',
  'get_application_branding',
  'update_application',
  'create_application',
  'claim_application',
  'get_instance_config',
  'get_instance_config_schema',
  'patch_instance_config',
  'put_instance_config',
  'list_native_applications',
  'create_ios_application',
  'create_android_application',
  'enable_native_api',
  'list_users',
  'update_user',
  'create_user',
  'revoke_client',
  'create_test_session',
  'list_redirect_urls',
  'create_redirect_url',
  'update_user_metadata',
  'list_organizations',
  'list_logs',
  'list_log_group_events',
  'get_user_activity',
  'get_organization_activity',
  'get_agent_activity',
  'list_organization_memberships',
  'list_user_organization_memberships',
  'list_domains',
  'get_deploy_oauth_providers',
  'create_production_instance',
  'get_domain_status',
  'check_domain_dns',
  'configure_mcp_server',
  'check_mcp_server',
  'get_user',
  'get_organization',
  'list_application_feedback',
  'get_mcp_analytics_report',
  'list_mcp_analytics_events',
  'list_support_tickets',
  'get_support_ticket',
  'create_support_ticket',
  'reply_to_support_ticket',
]
const allowed = (name: string) =>
  checkBody(
    provider,
    new TextEncoder().encode(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } }),
    ),
  ).allowed

const registration = async (id: (typeof OFFICIAL_MCP_PROVIDER_IDS)[number]) => {
  let sent: Record<string, unknown> = {}

  await registerClient(OFFICIAL_MCP_PROVIDERS[id], 'https://api.example.test/cb', (async (
    _url: string,
    init: { body?: string },
  ) => {
    sent = JSON.parse(init.body ?? '{}')

    return Response.json({ client_id: 'c' }, { status: 201 })
  }) as OAuthFetch)

  return sent
}

describe('Clerk provider', () => {
  test('matches the published discovery and refuses a moved endpoint', async () => {
    await verifyProvider(provider, serving())
    await expect(
      verifyProvider(
        provider,
        serving({ ...published.server, token_endpoint: 'https://evil.example/token' }),
      ),
    ).rejects.toMatchObject({ kind: 'metadata' })
  })

  test('asks for the workspace and its applications only, at registration and at sign-in', async () => {
    const url = new URL(
      authorizeUrl(provider, {
        clientId: 'c',
        redirectUri: 'https://x.test',
        state: 's',
        verifier: 'v',
      }),
    )

    expect(url.searchParams.get('scope')).toBe(SCOPES)
    expect((await registration('clerk')).scope).toBe(SCOPES)
  })

  test('no other provider registers differently', async () => {
    for (const id of OFFICIAL_MCP_PROVIDER_IDS.filter(
      (other) => other !== 'clerk' && other !== 'googlesheets',
    ))
      expect(await registration(id)).not.toHaveProperty('scope')
  })

  test('keeps the exact grant and refuses any other announced scope', () => {
    const answer = (scope: string) =>
      grantOf(
        { access_token: 'at', refresh_token: 'rt', token_type: 'bearer', scope },
        provider.scopes,
      )

    expect(answer(SCOPES).scopes).toEqual([...provider.scopes])
    for (const scope of published.resource.scopes_supported.filter(
      (item) => !provider.scopes.includes(item),
    ))
      expect(() => answer(`${SCOPES} ${scope}`)).toThrow()
  })

  test('runs only the identification and the list of applications', () => {
    expect(['whoami', 'list_applications'].every(allowed)).toBe(true)
    expect(REFUSED.filter(allowed)).toEqual([])
    expect(allowed('a_tool_added_later')).toBe(false)
  })
})
