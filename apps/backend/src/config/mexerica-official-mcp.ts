import { bool, optional, optionalList } from './env'

/**
 * Sign-in to official remote MCP servers with each person's own account. An explicit list
 * overrides the default catalog; a provider still needs the encrypted store and HTTPS callback.
 */
export function mexericaOfficialMcpConfig() {
  const explicitList = optional('MEXERICA_OFFICIAL_MCP_PROVIDERS')

  return {
    enabled: bool('MEXERICA_OFFICIAL_MCP', !explicitList),
    providers: explicitList
      ? optionalList('MEXERICA_OFFICIAL_MCP_PROVIDERS')
      : ['conty', 'himetrica', 'dinzo'],
    encryptionKey: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY'),
    encryptionKeyPrevious: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_PREVIOUS'),
    encryptionKeyId: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_ID') ?? 'default',
  }
}
