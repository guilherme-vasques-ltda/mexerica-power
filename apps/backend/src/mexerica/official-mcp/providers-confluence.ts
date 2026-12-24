import type { OfficialMcpProvider } from './provider-types'

const SERVER = 'https://mcp.atlassian.com'
const AUTHORIZATION_SERVER = 'https://auth.atlassian.com'
const TENANT = 'VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'

export const confluenceProviders = {
  confluence: {
    id: 'confluence',
    name: 'Confluence',
    resource: `${SERVER}/v2/mcp`,
    protectedResourceMetadata: `${SERVER}/.well-known/oauth-protected-resource/v2/mcp`,
    authorizationServerMetadata: `${AUTHORIZATION_SERVER}/.well-known/oauth-authorization-server/${TENANT}`,
    issuer: `${AUTHORIZATION_SERVER}/${TENANT}`,
    authorize: `${AUTHORIZATION_SERVER}/authorize`,
    token: `${AUTHORIZATION_SERVER}/oauth/token`,
    register: `${AUTHORIZATION_SERVER}/${TENANT}/dcr/register`,
    revoke: `${AUTHORIZATION_SERVER}/oauth/revoke`,
    issInResponse: false,
    // The same server serves Jira, search and writing, each with a scope of its own, never asked for.
    scopes: ['read:confluence:agent-interface', 'offline_access'],
    broadOnly: false,
    namedOnly: true,
    // support.atlassian.com/atlassian-ai-gateway/docs/supported-tools, group read_confluence. Its
    // arguments and its answer are narrowed to one page in `confluence.ts`.
    readTools: new Set(['getConfluenceContent']),
  },
} satisfies Record<string, OfficialMcpProvider>
