import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isBot } from '@/lib/agent/db/read-state'

import { providerAvailable } from './availability'
import { officialMcpProvider } from './providers'
import { officialMcpConnections, ready } from './store'

import type { AcpHttpMcpServer } from '@/lib/claude-code-preview/openab-acp-session'

/**
 * The official MCP servers a conversation receives: the owner's own active connections, on their
 * own turns, and under a Bot only those the owner allowed for that Bot. The runtime gets our proxy
 * address and the conversation bearer; the provider's token never leaves the server.
 */
export async function officialConversationMcpServers(input: {
  teamId: string
  userId: string
  conversationOwnerUserId: string
  conversationId: string
  agentRuntime?: string
  mount: string
  authorization: string
}): Promise<AcpHttpMcpServer[]> {
  if (!config.mexericaOfficialMcp.enabled) return []
  // Antigravity drops tools past a shared declaration budget with no error (#4148).
  if (input.agentRuntime === 'antigravity') return []
  if (input.userId !== input.conversationOwnerUserId) return []
  await ready()
  const connections = await officialMcpConnections()
    .find({ teamId: input.teamId, userId: input.userId, status: 'active' })
    .toArray()

  if (connections.length === 0) return []
  const source = await credentialSourceOf(input.conversationId)

  if (!source || source.userId !== input.userId) return []
  const bot = isBot(source) ? source.sessionId : null

  return connections.flatMap((connection) => {
    const provider = officialMcpProvider(connection.provider)

    if (!provider || !providerAvailable(provider)) return []
    if (bot && !connection.botIds.includes(bot)) return []

    return [
      {
        name: `mexerica-${provider.id}`,
        type: 'http' as const,
        url: `${input.mount}/official-mcp/${provider.id}`,
        headers: [{ name: 'Authorization', value: input.authorization }],
      },
    ]
  })
}
