import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'list_publications',
  'get_publication',
  'list_posts',
  'get_post',
  'get_post_content',
  'learn_post_authoring',
])

export const beehiiv: OfficialMcpProvider = {
  resource: 'https://mcp.beehiiv.com/mcp',
  protectedResourceMetadata: 'https://mcp.beehiiv.com/.well-known/oauth-protected-resource/mcp',
  authorizationServerMetadata: 'https://mcp.beehiiv.com/.well-known/oauth-authorization-server',
  issuer: 'https://mcp.beehiiv.com',
  authorize: 'https://mcp.beehiiv.com/authorize',
  token: 'https://mcp.beehiiv.com/token',
  register: 'https://mcp.beehiiv.com/register',
  revoke: null,
  issInResponse: false,
  broadOnly: false,
  namedOnly: true,
  id: 'beehiiv',
  name: 'beehiiv',

  scopes: ['read', 'write'],
  readTools,

  pilot: { granted: (name, scopes) => scopes.includes(readTools.has(name) ? 'read' : 'write') },
}
