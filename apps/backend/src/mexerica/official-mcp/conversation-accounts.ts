import { config } from '@/config'

import { botSourceOf } from '../bot-topics/bot-source'

import { providerAvailable } from './availability'
import { connectionView } from './grants'
import { accountGate } from './kept-accounts'
import { officialMcpProvider } from './providers'
import { officialMcpConnections, ready } from './store'

type OfficialAccount = {
  id: string
  server: string
  provider: string
  providerId: string
  label: string
}

/**
 * The owner's accounts a conversation may use, under a Bot or in its private topics only those the
 * owner allowed for that Bot. One to sign in again counts only where the tools themselves say so.
 * Each is its own server: `mexerica-titanos`, then `mexerica-titanos-2` and on, in the order they
 * were connected.
 */
export async function officialConversationAccounts(input: {
  teamId: string
  userId: string
  conversationId: string
  activeOnly?: boolean
}): Promise<OfficialAccount[]> {
  if (!config.mexericaOfficialMcp.enabled) return []
  await ready()
  const connections = await officialMcpConnections()
    .find({
      teamId: input.teamId,
      userId: input.userId,
      status: { $in: ['active', 'reconnect'] },
    })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  if (connections.length === 0) return []
  const source = await botSourceOf(input.conversationId)

  if (!source || source.userId !== input.userId) return []
  const open = await accountGate(source)
  const seen = new Map<string, number>()

  return connections.flatMap((connection) => {
    const provider = officialMcpProvider(connection.provider)

    if (!provider || !providerAvailable(provider)) return []
    if (connection.status !== 'active' && (input.activeOnly || !provider.signInLapses)) return []
    if (!open(connection)) return []
    const position = (seen.get(provider.id) ?? 0) + 1

    seen.set(provider.id, position)

    return [
      {
        id: connection._id.toHexString(),
        server:
          position === 1
            ? `mexerica-${provider.id}`
            : `mexerica-${provider.id}-${String(position)}`,
        provider: provider.name,
        providerId: provider.id,
        label: connectionView(connection).name,
      },
    ]
  })
}
