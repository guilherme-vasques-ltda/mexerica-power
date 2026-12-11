// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { getTeamMembers } from '@/lib/identity'

import type { StorageBot } from '../bot-storage/bots'

/** A bot may expose team knowledge only in its own team's internal channel. */
export async function internalChannel(bot: StorageBot, channelId: string) {
  const room = await getConversationBySessionId(channelId)

  if (
    !room ||
    room.teamId !== bot.teamId ||
    room.kind !== 'channel' ||
    room.archivedAt ||
    room.external ||
    isBotChat(room) ||
    room.guestAgentIds?.length ||
    !room.agentSessionIds?.includes(bot.sessionId)
  )
    return false
  const members = new Set((await getTeamMembers(bot.teamId)).map((m) => m.id))

  if (![room.userId, bot.userId, ...(room.participantIds ?? [])].every((id) => members.has(id)))
    return false
  for (const id of room.agentSessionIds) {
    const participant = await getConversationBySessionId(id)

    if (
      !participant ||
      !isBot(participant) ||
      participant.archivedAt ||
      participant.external ||
      participant.teamId !== bot.teamId ||
      !members.has(participant.userId) ||
      (id === bot.sessionId && participant.userId !== bot.userId)
    )
      return false
  }

  return true
}
