// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import type { Scope } from './contract'

const ROOM_LIMIT = 200

/**
 * A Bot keeps one session for every chat it speaks in, so what it read stays in that session.
 * External results may reach it only while every chat it speaks in has no person but the owner
 * of the connection: no other member, no team-wide access, no external link and no Bot of
 * someone else. Read again on each call; any doubt answers false.
 */
export async function ownerOnlyBot({ teamId, userId }: Scope, botId: string): Promise<boolean> {
  const rooms = await agentConversations()
    .find({ agentSessionIds: botId }, { limit: ROOM_LIMIT + 1 })
    .toArray()
  const live = rooms.filter((room) => !room.archivedAt)
  const agentIds = [...new Set([botId, ...live.flatMap((room) => room.agentSessionIds ?? [])])]
  const agents = await agentConversations()
    .find({ sessionId: { $in: agentIds } }, { limit: ROOM_LIMIT + 1 })
    .toArray()
  const links = await externalLinks([...agentIds, ...live.map((room) => room.sessionId)])
  const bot = agents.find((agent) => agent.sessionId === botId)

  if (rooms.length > ROOM_LIMIT || agents.length > ROOM_LIMIT) return false
  if (!bot || !isBot(bot) || bot.userId !== userId || !internal(bot, teamId, links)) return false

  return live.every(
    (room) =>
      internal(room, teamId, links) &&
      room.userId === userId &&
      (room.participantIds ?? []).every((id) => id === userId) &&
      generalAccessOf(room) === 'none' &&
      (room.agentSessionIds ?? []).every((id) => {
        const agent = agents.find((item) => item.sessionId === id)

        return !!agent && isBot(agent) && agent.userId === userId && internal(agent, teamId, links)
      }),
  )
}
