import type { OfficialMcpProvider } from './provider-types'

const ORIGIN = 'https://rankagents.app'

export const rankAgentsProviders = {
  rankagents: {
    id: 'rankagents',
    name: 'Rank Agents',
    resource: `${ORIGIN}/mcp/read`,
    protectedResourceMetadata: `${ORIGIN}/.well-known/oauth-protected-resource/mcp/read`,
    authorizationServerMetadata: `${ORIGIN}/.well-known/oauth-authorization-server`,
    issuer: ORIGIN,
    authorize: `${ORIGIN}/oauth/authorize`,
    token: `${ORIGIN}/oauth/token`,
    register: `${ORIGIN}/oauth/register`,
    revoke: `${ORIGIN}/oauth/revoke`,
    issInResponse: true,
    // The server also announces its editor's scopes; only the public reading one is ever asked for.
    scopes: ['public:read'],
    broadOnly: false,
    signInLapses: true,
    refreshRepeatable: true,
    namesAccount: true,
    readTools: new Set(['public_list', 'public_search', 'public_get', 'public_tiers']),
  },
} satisfies Record<string, OfficialMcpProvider>
