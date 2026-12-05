import { recordAgentEvent } from '@/lib/agent/db/events'
import { agentConversations, withTeamScope } from '@/lib/agent/db/shared'

type BotServer = { botId: string; serverId: string; userId: string; teamId: string }

/**
 * Adds a team MCP server to a Bot's selection, alone: a concurrent edit to the rest of the
 * selection survives, and the server stays opt-in for every Bot the person did not enable. Says
 * whether this call added it, so a card that then fails takes back only what it added.
 */
export async function selectMcpServerForBot(args: BotServer): Promise<'added' | 'present' | false> {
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
    { returnDocument: 'before' },
  )

  if (!updated) return false
  const before = updated.credentialAccess?.mcpServerIds ?? []

  if (before.includes(args.serverId)) return 'present'
  recordAgentEvent({
    conversationId: args.botId,
    event: 'credentials.updated',
    userId: args.userId,
    data: { mcpServerIds: [...before, args.serverId] },
  })

  return 'added'
}

/** Takes back a server a card added to a Bot's selection when that card then failed. */
export async function unselectMcpServerForBot(args: BotServer): Promise<void> {
  const now = new Date()
  const updated = await agentConversations().findOneAndUpdate(
    withTeamScope({ sessionId: args.botId, userId: args.userId }, args.teamId),
    {
      $pull: { 'credentialAccess.mcpServerIds': args.serverId },
      $set: { 'credentialAccess.updatedAt': now, 'credentialAccess.updatedBy': args.userId },
    },
    { returnDocument: 'after' },
  )

  if (!updated) return
  recordAgentEvent({
    conversationId: args.botId,
    event: 'credentials.updated',
    userId: args.userId,
    data: { mcpServerIds: updated.credentialAccess?.mcpServerIds ?? [] },
  })
}

export async function mcpServerSelectedForBot(args: BotServer): Promise<boolean> {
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
