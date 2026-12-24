import type { OfficialMcpProvider } from './provider-types'

const ORIGIN = 'https://mcp.clerk.com'
const ISSUER = 'https://clerk.clerk.com'

export const clerkProviders = {
  clerk: {
    id: 'clerk',
    name: 'Clerk',
    resource: `${ORIGIN}/mcp`,
    protectedResourceMetadata: `${ORIGIN}/.well-known/oauth-protected-resource/mcp`,
    authorizationServerMetadata: `${ISSUER}/.well-known/oauth-authorization-server`,
    issuer: ISSUER,
    authorize: `${ISSUER}/oauth/authorize`,
    token: `${ISSUER}/oauth/token`,
    register: `${ISSUER}/oauth/register`,
    revoke: `${ISSUER}/oauth/token/revoke`,
    issInResponse: true,
    // `user:org:read` makes Clerk ask which workspaces to share and ties the grant to them;
    // `offline_access` is always granted, so it is asked for openly. The server also announces
    // management, user, organization, log, domain, e-mail and support scopes: never asked for.
    scopes: ['user:org:read', 'applications:read', 'offline_access'],
    registersScopes: true,
    broadOnly: false,
    // clerk.com/docs/guides/ai/mcp/clerk-mcp-server, read on 2026-12-23. `applications:read` also
    // opens native apps, redirect URLs, agent feedback and metrics, which stay refused here.
    readTools: new Set(['whoami', 'list_applications']),
  },
} satisfies Record<string, OfficialMcpProvider>
