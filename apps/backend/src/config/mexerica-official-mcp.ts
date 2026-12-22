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
    /** Rank Agents is offered without being listed; false turns it off for everyone. */
    rankAgents: bool('MEXERICA_RANKAGENTS', true),
    /** Bling too (MEP-112); false turns it off for everyone. */
    bling: bool('MEXERICA_BLING', true),
    titanosStudioRead: bool('MEXERICA_TITANOS_STUDIO_READ', false),
    titanosPrivateMedia: bool('MEXERICA_TITANOS_PRIVATE_MEDIA', false),
    titanosProof: optional('MEXERICA_TITANOS_INTEGRATION_PROOF'),
    encryptionKey: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY'),
    encryptionKeyPrevious: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_PREVIOUS'),
    encryptionKeyId: optional('MEXERICA_OFFICIAL_MCP_ENCRYPTION_KEY_ID') ?? 'default',
  }
}
