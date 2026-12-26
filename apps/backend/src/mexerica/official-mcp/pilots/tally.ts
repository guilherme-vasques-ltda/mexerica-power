import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'list_workspaces',
  'list_forms',
  'load_form',
  'read_reference',
  'list_blocks',
])

export const tally: OfficialMcpProvider = {
  resource: 'https://api.tally.so/mcp',
  protectedResourceMetadata: 'https://api.tally.so/.well-known/oauth-protected-resource/mcp',
  authorizationServerMetadata: 'https://api.tally.so/.well-known/oauth-authorization-server/mcp',
  issuer: 'https://api.tally.so/mcp',
  authorize: 'https://api.tally.so/oauth/authorize',
  token: 'https://api.tally.so/oauth/token',
  register: 'https://api.tally.so/oauth/register/mcp',
  revoke: null,
  issInResponse: false,
  broadOnly: false,
  namedOnly: true,
  id: 'tally',
  name: 'Tally',

  scopes: ['mcp'],
  readTools,
  writeTools: new Set([
    'create_new_form',
    'set_form_title',
    'create_blocks',
    'configure_blocks',
    'update_text',
  ]),

  pilot: { granted: (_name, scopes) => scopes.includes('mcp') },
}
