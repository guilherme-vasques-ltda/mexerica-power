import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'list_projects',
  'get_project',
  'get_project_tools',
  'list_vaults',
  'get_vault',
  'list_folders',
  'list_documents',
  'get_document',
  'get_todoset',
  'list_todolists',
  'get_todolist',
  'list_todos',
  'get_todo',
])

export const basecamp: OfficialMcpProvider = {
  resource: 'https://mcp.basecamp.com/mcp',
  protectedResourceMetadata: 'https://mcp.basecamp.com/.well-known/oauth-protected-resource',
  authorizationServerMetadata: 'https://mcp.basecamp.com/.well-known/oauth-authorization-server',
  issuer: 'https://app.basecamp.com',
  authorize: 'https://app.basecamp.com/oauth/authorizations/new',
  token: 'https://app.basecamp.com/oauth/tokens',
  register: 'https://app.basecamp.com/oauth/clients',
  revoke: 'https://app.basecamp.com/oauth/revocations',
  issInResponse: true,
  broadOnly: false,
  namedOnly: true,
  id: 'basecamp',
  name: 'Basecamp',

  scopes: ['mcp', 'read', 'full', 'offline_access'],
  readTools,
  writeTools: new Set(['create_todo', 'complete_todo']),

  pilot: {
    accepts: (name, args) =>
      name !== 'create_todo' ||
      (!Object.hasOwn(args, 'assignee_ids') && !Object.hasOwn(args, 'completion_subscriber_ids')),
    granted: (name, scopes) =>
      scopes.includes('full') || (readTools.has(name) && scopes.includes('read')),
  },
}
