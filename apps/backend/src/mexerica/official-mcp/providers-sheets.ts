import { config } from '@/config'

import type { OfficialMcpProvider } from './provider-types'

export const sheetsProviders = {
  googlesheets: {
    id: 'googlesheets',
    name: 'Google Sheets',
    resource: 'https://sheetsmcp.googleapis.com/mcp/v1',
    protectedResourceMetadata: null,
    authorizationServerMetadata: 'https://accounts.google.com/.well-known/openid-configuration',
    issuer: 'https://accounts.google.com',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    register: null,
    revoke: 'https://oauth2.googleapis.com/revoke',
    issInResponse: false,
    scopes: ['openid', 'https://www.googleapis.com/auth/spreadsheets'],
    exactGrant: true,
    namedOnly: true,
    broadOnly: false,
    readTools: new Set(['get_values']),
    writeTools: new Set(['append_values']),
  },
} satisfies Record<string, OfficialMcpProvider>

export function validSheetsScopes(scopes: readonly string[]) {
  const expected = sheetsProviders.googlesheets.scopes

  return scopes.length === expected.length && expected.every((scope) => scopes.includes(scope))
}

export function sheetsClient(settings = config.mexericaOfficialMcp) {
  const { sheetsClientId: clientId, sheetsClientSecret: clientSecret } = settings

  if (
    !clientId ||
    !clientSecret ||
    clientId === config.auth.google.clientId?.trim() ||
    clientId === config.mexericaGoogleCalendar.clientId?.trim()
  )
    return null

  return { clientId, clientSecret }
}
