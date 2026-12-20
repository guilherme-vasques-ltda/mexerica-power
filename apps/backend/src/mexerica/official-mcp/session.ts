import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { isBot } from '@/lib/agent/db/read-state'

import { providerAvailable } from './availability'
import { officialMcpProvider } from './providers'
import { officialMcpConnections, ready } from './store'

import type { AcpHttpMcpServer } from '@/lib/claude-code-preview/openab-acp-session'

/**
 * The official MCP servers a conversation receives: the owner's own active accounts, on their
 * own turns, and under a Bot only those the owner allowed for that Bot. Each account is its own
 * server: `mexerica-titanos`, then `mexerica-titanos-2` and on, in the order they were connected.
 * The runtime gets our proxy address and the conversation bearer; the provider's token never
 * leaves the server.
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
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  if (connections.length === 0) return []
  const source = await credentialSourceOf(input.conversationId)

  if (!source || source.userId !== input.userId) return []
  const bot = isBot(source) ? source.sessionId : null
  const seen = new Map<string, number>()

  return connections.flatMap((connection) => {
    const provider = officialMcpProvider(connection.provider)

    if (!provider || !providerAvailable(provider)) return []
    if (bot && !connection.botIds.includes(bot)) return []
    const position = (seen.get(provider.id) ?? 0) + 1

    seen.set(provider.id, position)

    return [
      {
        name:
          position === 1
            ? `mexerica-${provider.id}`
            : `mexerica-${provider.id}-${String(position)}`,
        type: 'http' as const,
        url: `${input.mount}/official-mcp/${provider.id}/${connection._id.toHexString()}`,
        headers: [{ name: 'Authorization', value: input.authorization }],
      },
    ]
  })
}
