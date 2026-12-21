import { agentMessages, appendConversationMessages } from './db'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'

export function persistChannelPost(
  channel: AgentConversation & { teamId: string },
  {
    id,
    text,
    metadata,
    files,
  }: {
    id: string
    text: string
    metadata: MessageMetadata
    files?: object[]
  },
) {
  return appendConversationMessages({
    sessionId: channel.sessionId,
    userId: channel.userId,
    teamId: channel.teamId,
    messages: [
      {
        id,
        role: 'user',
        parts: [...(text ? [{ type: 'text', text }] : []), ...(files ?? [])],
        metadata,
      },
    ],
  })
}

export async function hasChannelPost(sessionId: string, userId: string, messageId: string) {
  return Boolean(
    await agentMessages().findOne({ sessionId, userId, messageId }, { projection: { _id: 1 } }),
  )
}
