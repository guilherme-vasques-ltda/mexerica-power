// What Mexerica says in a chat in an Agent's name, in that Agent's place. It wakes no other Agent.
import { getConversationBySessionId } from '@/lib/agent/db'
import { hasChannelPost, persistChannelPost } from '@/lib/agent/channel-post-transcript'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { accountLanguage } from '@/mexerica/push-copy'

import type { AgentConversation } from '@/lib/agent/db'
import type { SupportedLanguage } from '@/mexerica/error-copy'

/** Posts it once for each `id`, in the language of the Agent's owner. */
export async function postAgentNote(
  channelId: string,
  agentId: string,
  id: string | ((channel: AgentConversation) => Promise<string>),
  text: (language: SupportedLanguage) => string,
): Promise<void> {
  const [channel, agent] = await Promise.all([
    getConversationBySessionId(channelId),
    getConversationBySessionId(agentId),
  ])

  // People outside the team read an external chat, and this is about its owner's own setup.
  if (!channel?.teamId || channel.external || !agent) return
  const { sessionId, userId, teamId } = channel
  const postId = typeof id === 'string' ? id : await id(channel)

  if (await hasChannelPost(sessionId, userId, postId)) return
  await persistChannelPost(
    { ...channel, teamId },
    {
      id: postId,
      text: text(await accountLanguage(agent.userId)),
      metadata: {
        version: 1,
        sender: { type: 'agent', id: agentId, displayName: agent.title || 'Mexerica agent' },
        source: 'agent.thread',
        sourceSessionId: agentId,
        sentAt: new Date().toISOString(),
      },
    },
  )
  await bumpConversationActivity(sessionId, userId)
}
