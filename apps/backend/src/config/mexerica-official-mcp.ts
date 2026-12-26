import { bool, optional, optionalList } from './env'

/**
 * Sign-in to official remote MCP servers with each person's own account (MEP-1032). On by default,
 * and offered once the server has its key and public address; false turns it off for everyone.
 */
export function mexericaOfficialMcpConfig() {
  return {
    enabled: bool('MEXERICA_OFFICIAL_MCP', true),
    /** Only these are offered; empty offers every one that is ready. */
    providers: optionalList('MEXERICA_OFFICIAL_MCP_PROVIDERS'),
    sheetsClientId: optional('GOOGLE_SHEETS_AGENT_OAUTH_CLIENT_ID')?.trim(),
    sheetsClientSecret: optional('GOOGLE_SHEETS_AGENT_OAUTH_CLIENT_SECRET')?.trim(),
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
