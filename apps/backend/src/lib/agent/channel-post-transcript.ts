// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentMessages, appendConversationMessages } from './db'

import type { AgentConversation } from './db'
import type { MessageMetadata } from './message-metadata'
import type { Filter } from 'mongodb'

export function persistChannelPost(
  channel: AgentConversation & { teamId: string },
  {
    id,
    text,
    metadata,
    files,
    requireConversation,
  }: {
    id: string
    text: string
    metadata: MessageMetadata
    files?: object[]
    requireConversation?: Filter<AgentConversation>
  },
) {
  return appendConversationMessages({
    sessionId: channel.sessionId,
    userId: channel.userId,
    teamId: channel.teamId,
    ...(requireConversation ? { requireConversation } : {}),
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
