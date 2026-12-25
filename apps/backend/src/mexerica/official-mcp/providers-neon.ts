import { NEON_TOOLS } from './neon-tools'

import type { OfficialMcpProvider } from './provider-types'

const ORIGIN = 'https://mcp.neon.tech'

export const neonProviders = {
  neon: {
    id: 'neon',
    name: 'Neon',
    // The plain address: with parameters, Neon's page fixes the access and the person cannot choose
    // the project there. `neon.ts` pins every call to that project instead.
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
    scopes: ['read', 'write'],
    broadOnly: false,
    // Its writing ones too: `neon-tools.ts` says what each does, and which ask on a card.
    readTools: NEON_TOOLS,
  },
} satisfies Record<string, OfficialMcpProvider>
