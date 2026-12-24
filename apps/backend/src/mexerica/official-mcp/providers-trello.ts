import type { OfficialMcpProvider } from './provider-types'

const AUTHORIZATION_SERVER = 'https://auth.atlassian.com'
const TENANT = 'VCeDsk8ZHncYF1g234fKtc4lNipbBhu3'

export const trelloProviders = {
  trello: {
    id: 'trello',
    name: 'Trello',
    resource: 'https://mcp.trello.com/v1',
    protectedResourceMetadata: 'https://mcp.trello.com/.well-known/oauth-protected-resource/v1',
    authorizationServerMetadata: `${AUTHORIZATION_SERVER}/.well-known/oauth-authorization-server/${TENANT}`,
    issuer: `${AUTHORIZATION_SERVER}/${TENANT}`,
    authorize: `${AUTHORIZATION_SERVER}/authorize`,
    token: `${AUTHORIZATION_SERVER}/oauth/token`,
    register: `${AUTHORIZATION_SERVER}/${TENANT}/dcr/register`,
    revoke: `${AUTHORIZATION_SERVER}/oauth/revoke`,
    issInResponse: false,
    // Writing, members, Inbox and Planner have scopes of their own, never asked for.
    scopes: ['read:board:trello', 'offline_access'],
    broadOnly: false,
    namedOnly: true,
    // github.com/atlassian/trello-mcp-server, skills/trello-use: each tool runs the operation named
    // in `action`, so only the ones that list boards are allowed.
    readTools: new Set(['trelloReadBoard']),
    dispatchTool: {
      name: 'trelloReadBoard',
      argument: 'action',
      local: new Set(['list', 'list_by_workspace']),
    },
  },
} satisfies Record<string, OfficialMcpProvider>
