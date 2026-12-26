import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set(['get_availability', 'get_bookings'])

export const cal: OfficialMcpProvider = {
  resource: 'https://mcp.cal.com/mcp',
  protectedResourceMetadata: 'https://mcp.cal.com/.well-known/oauth-protected-resource/mcp',
  authorizationServerMetadata: 'https://mcp.cal.com/.well-known/oauth-authorization-server',
  issuer: 'https://mcp.cal.com',
  authorize: 'https://mcp.cal.com/oauth/authorize',
  token: 'https://mcp.cal.com/oauth/token',
  register: 'https://mcp.cal.com/oauth/register',
  revoke: 'https://mcp.cal.com/oauth/revoke',
  issInResponse: false,
  broadOnly: false,
  namedOnly: true,
  id: 'cal',
  name: 'Cal.com',
  endpoint: 'https://mcp.cal.com/mcp?toolsets=bookings,availability',
  scopes: [],
  readTools,

  pilot: { granted: () => true },
}
