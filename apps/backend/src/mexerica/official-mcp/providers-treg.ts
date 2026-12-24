import type { OfficialMcpProvider } from './provider-types'

const TREG_ORIGIN = 'https://treg.to'

/**
 * Treg sells tools by the call from the person's own balance (MEP-1977). Only treg:call can run
 * one, and it is never asked for, so Treg itself refuses a paid call from this sign-in.
 */
export const tregProviders = {
  treg: {
    id: 'treg',
    name: 'Treg',
    resource: `${TREG_ORIGIN}/mcp/`,
    protectedResourceMetadata: `${TREG_ORIGIN}/.well-known/oauth-protected-resource`,
    authorizationServerMetadata: `${TREG_ORIGIN}/.well-known/oauth-authorization-server`,
    issuer: TREG_ORIGIN,
    authorize: `${TREG_ORIGIN}/oauth/authorize`,
    token: `${TREG_ORIGIN}/oauth/token`,
    register: `${TREG_ORIGIN}/oauth/register`,
    revoke: `${TREG_ORIGIN}/oauth/revoke`,
    issInResponse: false,
    scopes: ['treg:catalog', 'treg:read'],
    broadOnly: false,
    scopeAlwaysNamed: true,
    // github.com/superdesigndev/treg, docs/context/architecture/mcp-oauth.md: lookups only.
    // call_result stays out: it reads the calls of the whole team.
    readTools: new Set(['catalog_search', 'catalog_get', 'balance', 'my_tools', 'resources_list']),
  },
} satisfies Record<string, OfficialMcpProvider>
