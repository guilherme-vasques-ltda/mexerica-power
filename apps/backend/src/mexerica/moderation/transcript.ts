import { agentConversations } from '@/lib/agent/db/shared'

import type { ConversationTranscriptSync } from '@/lib/agent/db/transcript-types'
import type { ClientSession } from 'mongodb'

export async function withoutModeratedMessages(
  data: ConversationTranscriptSync,
  session?: ClientSession,
) {
  if (!data.messages.length) return data
  const ids = data.messages.map(({ id }) => id)
  const row = await agentConversations().findOne(
    { sessionId: data.sessionId, userId: data.userId, moderatedMessageIds: { $in: ids } },
    { projection: { moderatedMessageIds: 1 }, session },
  )

  if (!row?.moderatedMessageIds?.length) return data
  const denied = new Set(row.moderatedMessageIds)
  const firstWasRemoved = denied.has(data.messages[0]!.id)

  return {
    ...data,
    messages: data.messages.filter(({ id }) => !denied.has(id)),
    ...(firstWasRemoved ? { firstMessage: '', preserveTitle: true } : {}),
  }
}
