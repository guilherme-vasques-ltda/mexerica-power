// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { getTeamMembers } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import type { Scope } from './contract'
import type { AgentConversation } from '@/lib/agent/db/shared'

const ROOM_LIMIT = 200

/** Who else can read what a Bot says: nobody, other people, or an external channel. */
export type BotAudience = 'owner' | 'people' | 'external'

/**
 * A Bot keeps one session for every chat it speaks in, so what it read stays in that session.
 * External results may reach it only while every chat it speaks in has no person but the owner
 * of the connection. Team-wide access counts only when the team has another member. Read again
 * on each call; any doubt answers `people`.
 */
export async function botAudience({ teamId, userId }: Scope, botId: string): Promise<BotAudience> {
  const [rooms, roster] = await Promise.all([
    agentConversations()
      .find({ agentSessionIds: botId }, { limit: ROOM_LIMIT + 1 })
      .toArray(),
    getTeamMembers(teamId),
  ])
  const live = rooms.filter((room) => !room.archivedAt)
  const agentIds = [...new Set([botId, ...live.flatMap((room) => room.agentSessionIds ?? [])])]
  const roomIds = live.map((room) => room.sessionId)
  const [agents, links] = await Promise.all([
    agentConversations()
      .find({ sessionId: { $in: agentIds } }, { limit: ROOM_LIMIT + 1 })
      .toArray(),
    externalLinks([...agentIds, ...roomIds]),
  ])
  const bot = agents.find((agent) => agent.sessionId === botId)

  if (rooms.length > ROOM_LIMIT || agents.length > ROOM_LIMIT) return 'people'
  if (!bot || !isBot(bot) || bot.userId !== userId || bot.teamId !== teamId) return 'people'
  if ([...agentIds, ...roomIds].some((id) => links.has(id))) return 'external'
  if (!roster.some((member) => member.id === userId)) return 'people'
  const alone = roster.every((member) => member.id === userId)
  const ownBot = (id: string) => {
    const agent = agents.find((item) => item.sessionId === id)

    return !!agent && isBot(agent) && agent.userId === userId && internal(agent, teamId, links)
  }
  const ownerOnly = (room: AgentConversation) =>
    internal(room, teamId, links) &&
    room.userId === userId &&
    (room.participantIds ?? []).every((id) => id === userId) &&
    (alone || generalAccessOf(room) === 'none') &&
    (room.agentSessionIds ?? []).every(ownBot)

  return internal(bot, teamId, links) && live.every(ownerOnly) ? 'owner' : 'people'
}
