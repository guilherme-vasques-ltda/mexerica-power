// The one audience rule for showing something of a confirmation wait in an Agent's chat: the
// deadline notice and the card (MEP-2636) both go only where the owner alone reads.
import { isBot } from '@/lib/agent/db/access'
import { relayRoom } from '@/mexerica/bot-topics/relay-authorization'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import { onlyOwnerReads } from '../repair/audience'

import type { AgentConversation } from '@/lib/agent/db'

/** The owner's private chat with the Agent this conversation is, while neither has other readers. */
export async function ownerPrivateBotChat(bot: AgentConversation & { teamId: string }) {
  const { teamId, userId, sessionId } = bot

  if (bot.archivedAt || !isBot(bot) || !(await onlyOwnerReads({ teamId, userId, sessionId })))
    return null
  const chat = await relayRoom(bot, false)

  return chat && internal(chat, teamId, await externalLinks([chat.sessionId])) ? chat : null
}
