import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'search_meetings',
  'get_meetings',
  'list_meetings',
  'list_meeting_folders',
])

export const granola: OfficialMcpProvider = {
  resource: 'https://mcp.granola.ai/mcp',
  protectedResourceMetadata: 'https://mcp.granola.ai/.well-known/oauth-protected-resource/mcp',
  authorizationServerMetadata: 'https://mcp.granola.ai/.well-known/oauth-authorization-server',
  issuer: 'https://mcp-auth.granola.ai',
  authorize: 'https://mcp-auth.granola.ai/oauth2/authorize',
  token: 'https://mcp-auth.granola.ai/oauth2/token',
  register: 'https://mcp-auth.granola.ai/oauth2/register',
  revoke: 'https://mcp-auth.granola.ai/oauth2/revoke',
  issInResponse: true,
  broadOnly: false,
  namedOnly: true,
  id: 'granola',
  name: 'Granola',

  scopes: ['mcp', 'offline_access'],
  readTools,
  writeTools: new Set(['update_meeting_title', 'add_note_to_folder', 'remove_note_from_folder']),

  pilot: { granted: (_name, scopes) => scopes.includes('mcp') },
}
