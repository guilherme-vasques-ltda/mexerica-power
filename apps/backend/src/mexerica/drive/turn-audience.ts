// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'
import { getTeamMembers } from '@/lib/identity'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import type { StorageBot } from '../bot-storage/bots'
import type { AgentConversation } from '@/lib/agent/db/shared'

/** Both endpoints of an owner DM must still be private and internal. */
export async function internalBot(bot: StorageBot, chat?: string) {
  const { teamId, userId, sessionId } = bot
  const [agent, room, links] = await Promise.all([
    getConversationBySessionId(sessionId),
    chat ? getConversationBySessionId(chat) : null,
    externalLinks(chat ? [sessionId, chat] : [sessionId]),
  ])

  if (!agent || !isBot(agent) || agent.userId !== userId || !internal(agent, teamId, links))
    return false
  if (!chat) return true

  return (
    !!room &&
    isBotChat(room) &&
    room.userId === userId &&
    room.agentSessionIds?.[0] === sessionId &&
    room.generalAccess === 'none' &&
    internal(room, teamId, links) &&
    (await ownerBotChat(sessionId, userId)) === chat
  )
}

/** A bot may expose team knowledge only in its own team's internal channel. */
export async function internalChannel(bot: StorageBot, channelId: string) {
  const room = await getConversationBySessionId(channelId)

  if (!room?.agentSessionIds?.includes(bot.sessionId)) return false

  return internalGroup(room, bot.teamId, bot)
}

export async function internalGroup(room: AgentConversation, teamId: string, bot?: StorageBot) {
  if (room.kind !== 'channel' || isBotChat(room)) return false
  const ids = room.agentSessionIds ?? []
  const [links, roster] = await Promise.all([
    externalLinks([room.sessionId, ...ids]),
    getTeamMembers(teamId),
  ])
  const members = new Set(roster.map((m) => m.id))

  if (
    !internal(room, teamId, links) ||
    ![room.userId, ...(room.participantIds ?? [])].every((id) => members.has(id))
  )
    return false
  for (const id of ids) {
    const participant = await getConversationBySessionId(id)

    if (
      !participant ||
      !isBot(participant) ||
      !internal(participant, teamId, links) ||
      !members.has(participant.userId) ||
      (id === bot?.sessionId && participant.userId !== bot.userId)
    )
      return false
  }

  return true
}
