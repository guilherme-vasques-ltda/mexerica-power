import { recordAgentEvent } from '@/lib/agent/db/events'
import { agentConversations, withTeamScope } from '@/lib/agent/db/shared'

/**
 * Adds a team MCP server to a Bot's selection, alone: a concurrent edit to the rest of the
 * selection survives, and the server stays opt-in for every Bot the person did not enable.
 */
export async function selectMcpServerForBot(args: {
  botId: string
  serverId: string
  userId: string
  teamId: string
}): Promise<boolean> {
  const now = new Date()
  const updated = await agentConversations().findOneAndUpdate(
    withTeamScope({ sessionId: args.botId, userId: args.userId }, args.teamId),
    {
      $addToSet: { 'credentialAccess.mcpServerIds': args.serverId },
      $set: {
        'credentialAccess.updatedAt': now,
        'credentialAccess.updatedBy': args.userId,
        lastActiveAt: now,
      },
    },
    { returnDocument: 'after' },
  )

  if (!updated) return false
  recordAgentEvent({
    conversationId: args.botId,
    event: 'credentials.updated',
    userId: args.userId,
    data: { mcpServerIds: updated.credentialAccess?.mcpServerIds ?? [args.serverId] },
  })

  return true
}

export async function mcpServerSelectedForBot(args: {
  botId: string
  serverId: string
  userId: string
  teamId: string
}): Promise<boolean> {
  const found = await agentConversations().findOne(
    withTeamScope(
      {
        sessionId: args.botId,
        userId: args.userId,
        'credentialAccess.mcpServerIds': args.serverId,
      },
      args.teamId,
    ),
    { projection: { _id: 1 } },
  )

  return found !== null
}
