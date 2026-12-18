import { agentConversations } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'

import { availableProvider, providerAvailable } from './availability'
import { closeConnection, connectionView, discardPending } from './grants'
import { currentEntry } from './membership'
import { OFFICIAL_MCP_PROVIDER_IDS, officialMcpProvider } from './providers'
import { officialMcpConnections, officialMcpPending, ready } from './store'

import type { FlowDeps, OfficialMcpConnectionView } from './grants'
import type { OfficialMcpProvider } from './providers'

/** The catalog for one person: every provider, whether it can be used, and their connection. */
export async function listForPerson(input: { teamId: string; userId: string }) {
  await ready()
  const membership = await currentEntry(input.teamId, input.userId)
  const connections =
    membership === null
      ? []
      : await officialMcpConnections()
          .find({
            teamId: input.teamId,
            userId: input.userId,
            membership,
            status: { $ne: 'closing' },
          })
          .toArray()

  return OFFICIAL_MCP_PROVIDER_IDS.map((id) => {
    const provider = officialMcpProvider(id)!
    const connection = connections.find((row) => row.provider === id)

    return {
      id,
      name: provider.name,
      available: providerAvailable(provider),
      broadOnly: provider.broadOnly,
      ...(connection ? { connection: connectionView(connection) } : {}),
    }
  })
}

/** Disconnects at once (the proxy stops on the status), then revokes at the provider. */
export async function disconnect(
  input: { teamId: string; userId: string; provider: string },
  deps: FlowDeps = {},
): Promise<{ revoked: boolean }> {
  const provider = officialMcpProvider(input.provider)

  if (!provider) throw new AppError(404, 'official_mcp_not_found', 'Connection not found')
  await ready()
  for (const pending of await officialMcpPending()
    .find({ teamId: input.teamId, userId: input.userId, provider: provider.id })
    .toArray())
    await discardPending(pending, deps.fetch)
  const closed = await closeConnection(
    {
      teamId: input.teamId,
      userId: input.userId,
      provider: provider.id,
      status: { $ne: 'closing' },
    },
    deps.fetch,
  )

  if (!closed.found) throw new AppError(404, 'official_mcp_not_found', 'Connection not found')

  return { revoked: closed.revoked }
}

/** The person's own live Bots in this team allowed to use the connection, replacing the list. */
export async function setBots(input: {
  teamId: string
  userId: string
  provider: string
  botIds: string[]
}): Promise<OfficialMcpConnectionView> {
  const provider = availableProvider(input.provider)
  const wanted = [...new Set(input.botIds)]

  await ready()
  const bots = wanted.length
    ? await agentConversations()
        .find(
          { sessionId: { $in: wanted }, userId: input.userId, teamId: input.teamId },
          { projection: { sessionId: 1, userId: 1, teamId: 1, kind: 1, avatar: 1, archivedAt: 1 } },
        )
        .toArray()
    : []

  if (
    !wanted.every((id) =>
      bots.some((bot) => bot.sessionId === id && isLiveBotOf(bot, input.userId, input.teamId)),
    )
  ) {
    throw new AppError(400, 'official_mcp_bot_invalid', 'Choose your own Bots in this team')
  }
  const updated = await officialMcpConnections().findOneAndUpdate(
    { teamId: input.teamId, userId: input.userId, provider: provider.id, status: 'active' },
    { $set: { botIds: wanted, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!updated) throw new AppError(404, 'official_mcp_not_found', 'Connection not found')

  return connectionView(updated)
}

/** Every connection and sign-in matched: revoked where possible, then removed. */
export async function eraseWhere(
  filter: { teamId?: string; userId?: string; membership?: { $ne: number } },
  deps: FlowDeps = {},
): Promise<void> {
  await ready()
  for (const pending of await officialMcpPending().find(filter).toArray())
    await discardPending(pending, deps.fetch)
  for (const row of await officialMcpConnections().find(filter).toArray())
    await closeConnection({ _id: row._id }, deps.fetch)
}
