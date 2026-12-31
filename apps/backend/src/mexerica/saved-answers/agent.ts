// Which Agent a conversation belongs to. A topic is another conversation with the same Agent, so
// what is kept for the Agent is its root's, and the topic's own restrictions and the root's both hold.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/root'
import { externalLinks, internal } from '@/mexerica/internal-audience'

import type { AgentConversation } from '@/lib/agent/db/shared'

async function privateTopic(topic: AgentConversation) {
  return (
    Boolean(topic.teamId) &&
    !topic.kind &&
    generalAccessOf(topic) === 'none' &&
    !topic.participantIds?.some((id) => id !== topic.userId) &&
    internal(topic, topic.teamId!, await externalLinks([topic.sessionId]))
  )
}

/** The Agent of its own chat or of a private topic; nothing for any other conversation. */
export async function agentOf(conversation: AgentConversation, live = false) {
  if (isBot(conversation)) return conversation
  if (!conversation.botTopicOf || !(await privateTopic(conversation))) return

  return (await resolveBotTopicRoot(conversation, live)) ?? undefined
}

/** The conversation and, for a topic, the Agent it hangs from: both must allow memory. */
export async function withRoot(conversation: AgentConversation): Promise<AgentConversation[]> {
  const { botTopicOf, userId, teamId } = conversation

  if (!botTopicOf) return [conversation]
  const root = await agentConversations().findOne({ sessionId: botTopicOf, userId, teamId })

  return root ? [conversation, root] : [conversation]
}
