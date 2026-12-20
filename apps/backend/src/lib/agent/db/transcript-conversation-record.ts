import { clearNextPromptFields } from '@/mexerica/next-prompt/store'

import { fallbackTitle } from '../title-fallback'

import { agentConversations, withTeamScope } from './shared'

import type { ConversationTranscriptSync } from './transcript-types'
import type { ClientSession } from 'mongodb'

export async function recordTranscript(
  data: ConversationTranscriptSync,
  count: number,
  now: Date,
  // An append's messages may be a recent window, whose first is not the conversation's.
  setFirstMessage = true,
  session?: ClientSession,
  endsInUser = data.messages.at(-1)?.role === 'user',
) {
  const set: Record<string, unknown> = {
    ...(setFirstMessage ? { firstMessage: data.firstMessage.slice(0, 500) } : {}),
    messageCount: count,
    transcriptUpdatedAt: now,
    transcriptWrittenAt: now,
    lastActiveAt: now,
    ...(data.teamId ? { teamId: data.teamId } : {}),
    ...(data.credentialAccess ? { credentialAccess: data.credentialAccess } : {}),
  }

  if (!data.preserveTitle) set.title = data.title || fallbackTitle(data.firstMessage)

  await agentConversations().updateOne(
    withTeamScope({ sessionId: data.sessionId, userId: data.userId }, data.teamId),
    { $set: set, ...(endsInUser ? { $unset: clearNextPromptFields } : {}) },
    { session },
  )
}
