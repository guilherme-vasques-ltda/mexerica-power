import { config } from '@/config'

import { botPacksForTurn } from '../bot-packs/context'

import { officialConversationAccounts } from './conversation-accounts'

import type { AcpHttpMcpServer } from '@/lib/claude-code-preview/openab-acp-session'

/**
 * The official MCP servers a conversation receives, on the owner's own turns only, less those the
 * Bot's packs keep out of this turn. The runtime gets our proxy address and the conversation bearer;
 * the provider's token never leaves the server.
 */
export async function officialConversationMcpServers(input: {
  teamId: string
  userId: string
  conversationOwnerUserId: string
  conversationId: string
  agentRuntime?: string
  mount: string
  authorization: string
  turnKey?: string
}): Promise<AcpHttpMcpServer[]> {
  if (!config.mexericaOfficialMcp.enabled) return []
  // Antigravity drops tools past a shared declaration budget with no error (#4148).
  if (input.agentRuntime === 'antigravity') return []
  if (input.userId !== input.conversationOwnerUserId) return []
  const accounts = await officialConversationAccounts(input)

  if (accounts.length === 0) return []
  const packs = await botPacksForTurn({
    sessionId: input.conversationId,
    teamId: input.teamId,
    turn: input.turnKey,
  })

  return accounts
    .filter(({ id }) => !packs?.hiddenConnectorIds.has(id))
    .map(({ id, server, providerId }) => ({
      name: server,
      type: 'http' as const,
      url: `${input.mount}/official-mcp/${providerId}/${id}`,
      headers: [{ name: 'Authorization', value: input.authorization }],
    }))
}
