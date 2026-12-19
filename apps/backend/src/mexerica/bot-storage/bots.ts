import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { botLike } from '@/mexerica/berga/full-access'

export type StorageBot = { teamId: string; sessionId: string; userId: string }

/** The bot a conversation is, or whose owner's 1:1 chat it is, in that team; else null. */
export async function botOfConversation(
  sessionId: string,
  teamId: string,
): Promise<StorageBot | null> {
  const conversation = await getConversationBySessionId(sessionId)

  if (conversation?.teamId !== teamId) return null
  let bot = botLike(conversation) ? conversation : null

  if (!bot && isBotChat(conversation)) {
    const botId = conversation.agentSessionIds?.[0]
    const found = botId ? await getConversationBySessionId(botId) : null

    bot = found && isBot(found) && found.userId === conversation.userId ? found : null
  }
  if (bot?.teamId !== teamId) return null

  return { teamId, sessionId: bot.sessionId, userId: bot.userId }
}
