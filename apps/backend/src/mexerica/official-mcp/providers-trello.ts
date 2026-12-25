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
    // Every scope the server publishes. The person may leave some out on Atlassian's page.
    scopes: [
      'offline_access',
      'read:me',
      'read:account',
      'read:board:trello',
      'write:board:trello',
      'read:organization:trello',
      'write:organization:trello',
      'read:member:trello',
      'read:member.inbox:trello',
      'write:member.inbox:trello',
      'read:member.planner:trello',
      'write:member.planner:trello',
    ],
    broadOnly: false,
    // github.com/atlassian/trello-mcp-server (README and skills/trello-use), read on 2026-12-25.
    // Atlassian splits reading and writing by tool, and offers no permanent deletion.
    readTools: new Set([
      'trelloReadBoard',
      'trelloReadCard',
      'trelloReadChecklist',
      'trelloReadInbox',
      'trelloReadList',
      'trelloReadMember',
      'trelloReadPlanner',
      'trelloReadWorkspace',
      'trelloSearch',
    ]),
    writeTools: new Set([
      'trelloWriteBoard',
      'trelloWriteCard',
      'trelloWriteChecklist',
      'trelloWriteInbox',
      'trelloWriteList',
      'trelloWritePlanner',
    ]),
  },
} satisfies Record<string, OfficialMcpProvider>
