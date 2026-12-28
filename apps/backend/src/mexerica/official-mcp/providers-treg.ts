import type { OfficialMcpProvider } from './provider-types'

const TREG_ORIGIN = 'https://treg.to'

/**
 * Treg sells tools by the call from the person's own balance (MEP-1977). treg:call can run one, so
 * the proxy never lets that call through: it runs only in `treg/tools.ts`, after the person
 * approves the price in the conversation.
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
    scopes: ['treg:catalog', 'treg:call', 'treg:read'],
    broadOnly: false,
    exactGrant: true,
    // github.com/superdesigndev/treg, docs/context/architecture/mcp-oauth.md: free lookups, and
    // the state and the stored answer of a use already paid for.
    readTools: new Set([
      'catalog_search',
      'catalog_get',
      'balance',
      'my_tools',
      'resources_list',
      'task_status',
      'call_result',
    ]),
    // Without an id, call_result lists what the whole team ran.
    neededArgument: { call_result: 'call_id' },
    refusalHint: ' A paid Treg tool runs only with treg_call, which asks the person first.',
  },
} satisfies Record<string, OfficialMcpProvider>
