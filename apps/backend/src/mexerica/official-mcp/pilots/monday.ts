import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set(['get_board_info', 'get_board_items_page', 'get_column_type_info'])

export const monday: OfficialMcpProvider = {
  resource: 'https://mcp.monday.com/mcp',
  protectedResourceMetadata: 'https://mcp.monday.com/.well-known/oauth-protected-resource',
  authorizationServerMetadata: 'https://mcp.monday.com/.well-known/oauth-authorization-server',
  issuer: 'https://auth.monday.com/mcp',
  authorize: 'https://auth.monday.com/oauth2/authorize',
  token: 'https://auth.monday.com/oauth_ms/oauth/token',
  register: 'https://auth.monday.com/oauth_ms/oauth/register',
  revoke: 'https://auth.monday.com/oauth_ms/oauth/revoke',
  issInResponse: true,
  broadOnly: false,
  namedOnly: true,
  id: 'monday',
  name: 'monday.com',

  scopes: [],
  readTools,
  writeTools: new Set(['create_item', 'change_item_column_values']),

  pilot: { granted: () => true },
}
