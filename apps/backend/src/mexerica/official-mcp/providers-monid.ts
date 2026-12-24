import type { OfficialMcpProvider } from './provider-types'

const MONID_AUTH = 'https://clerk.app.monid.ai'

/**
 * Monid sells tools by the call from the person's own balance (MEP-1976). Its sign-in has no
 * read-only permission, so running a tool, topping up and releasing a resource are refused here.
 */
export const monidProviders = {
  monid: {
    id: 'monid',
    name: 'Monid',
    resource: 'https://mcp.monid.ai/v1',
    protectedResourceMetadata: 'https://mcp.monid.ai/.well-known/oauth-protected-resource/v1',
    authorizationServerMetadata: `${MONID_AUTH}/.well-known/oauth-authorization-server`,
    issuer: MONID_AUTH,
    authorize: `${MONID_AUTH}/oauth/authorize`,
    token: `${MONID_AUTH}/oauth/token`,
    register: `${MONID_AUTH}/oauth/register`,
    revoke: `${MONID_AUTH}/oauth/token/revoke`,
    issInResponse: true,
    scopes: ['openid', 'offline_access', 'user:org:read'],
    broadOnly: true,
    // github.com/monid-ai/plugins, "MCP tools": the free lookups only.
    readTools: new Set([
      'monid_discover',
      'monid_inspect',
      'monid_get_run',
      'monid_list_runs',
      'monid_balance',
      'monid_list_workspaces',
      'monid_list_resources',
      'monid_get_resource',
      'monid_list_resource_events',
    ]),
  },
} satisfies Record<string, OfficialMcpProvider>
