// Why an Agent did not answer in a chat, said there: a refusal before the model leaves no trace in the
// run, which is where the apps look for one. It wakes no other Agent, so two of them never answer each
// other's refusal, and it comes once for each message of a person.
import { getConversationBySessionId } from '@/lib/agent/db'
import { hasChannelPost, persistChannelPost } from '@/lib/agent/channel-post-transcript'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { agentMessages } from '@/lib/agent/db/shared'
import { accountLanguage } from '@/mexerica/push-copy'

import { chromeCopy } from './model-refusal'

/** The Desktop knows the post by it (AgentPostNote.tsx), and offers the model list there. */
export const REFUSAL_POST = 'chrome-model-'

export async function postModelRefusal(
  channelId: string,
  agentId: string,
  code: string,
): Promise<void> {
  const [channel, agent] = await Promise.all([
    getConversationBySessionId(channelId),
    getConversationBySessionId(agentId),
  ])

  // People outside the team read an external chat, and this is about its owner's Chrome.
  if (!channel?.teamId || channel.external || !agent) return
  const { sessionId, userId, teamId } = channel
  const asked = await agentMessages().findOne(
    { sessionId, userId, 'metadata.sender.type': 'user' },
    { projection: { messageId: 1 }, sort: { index: -1 } },
  )
  const id = `${REFUSAL_POST}${agentId}-${asked?.messageId ?? 'start'}`

  if (await hasChannelPost(sessionId, userId, id)) return
  await persistChannelPost(
    { ...channel, teamId },
    {
      id,
      text: chromeCopy(code, await accountLanguage(agent.userId)),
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
