import { bool, optional, optionalList } from './env'

/**
 * Sign-in to official remote MCP servers with each person's own account (MEP-1032). Off by
 * default; each provider is offered only when it is also listed, so one can be enabled at a time
 * after its tools were confirmed with a real account.
 */
export function mexericaOfficialMcpConfig() {
  return {
    enabled: bool('MEXERICA_OFFICIAL_MCP', false),
    providers: optionalList('MEXERICA_OFFICIAL_MCP_PROVIDERS'),
    titanosStudioRead: bool('MEXERICA_TITANOS_STUDIO_READ', false),
    encryptionKey: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY'),
    encryptionKeyPrevious: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_PREVIOUS'),
    encryptionKeyId: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_ID') ?? 'default',
  }
}
