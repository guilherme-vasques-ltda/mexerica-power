import { agentConversations } from '@/lib/agent/db/shared'
import { ownerBotChat } from '@/lib/agent/decision-channel-reply'

/**
 * The owner's one private chat with this Bot, and only that: a chat started as a group is not it,
 * even while the owner and the Bot are alone there, since anyone may be brought in.
 */
export async function oneToOneChat(sessionId: string, userId: string) {
  const chat = await ownerBotChat(sessionId, userId)
  const group =
    chat && (await agentConversations().countDocuments({ sessionId: chat, group: true }))

  return chat && group === 0 ? chat : undefined
}
