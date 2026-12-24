import type { OfficialMcpProvider } from './provider-types'

const ORIGIN = 'https://mcp.neon.tech'

export const neonProviders = {
  neon: {
    id: 'neon',
    name: 'Neon',
    // The plain address: with parameters, Neon's page fixes the access and the person cannot choose
    // the project there. `neon.ts` narrows every call instead.
    resource: `${ORIGIN}/mcp`,
    protectedResourceMetadata: `${ORIGIN}/.well-known/oauth-protected-resource/mcp`,
    authorizationServerMetadata: `${ORIGIN}/.well-known/oauth-authorization-server`,
    issuer: ORIGIN,
    authorize: `${ORIGIN}/api/authorize`,
    token: `${ORIGIN}/api/token`,
    register: `${ORIGIN}/api/register`,
    revoke: `${ORIGIN}/api/revoke`,
    issInResponse: true,
    revokeRefused: true,
    scopes: ['read'],
    broadOnly: false,
    readTools: new Set(['list_branches']),
  },
} satisfies Record<string, OfficialMcpProvider>
