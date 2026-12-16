// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { agentConversations, withTeamScope } from './shared'
import { appendTranscriptMessages } from './transcript'

import type { AgentConversation } from './shared'
import type { ConversationTranscriptSync } from './transcript'
import type { Filter } from 'mongodb'

/** A runtime-owned turn, appended outside any interactive turn. */
export function appendAutonomousConversationTurn(data: {
  sessionId: string
  userId: string
  teamId: string
  message: { id: string; parts: unknown[] }
  locale?: string
  provider?: string
}): Promise<boolean> {
  const { message, ...rest } = data

  return appendConversationMessages({
    ...rest,
    messages: [{ ...message, role: 'assistant', turnOrigin: 'autonomous' }],
  })
}

/** Appends messages to an existing conversation; false when it does not exist. */
export async function appendConversationMessages(data: {
  sessionId: string
  userId: string
  teamId: string
  messages: ConversationTranscriptSync['messages']
  locale?: string
  provider?: string
  requireConversation?: Filter<AgentConversation>
  requireNewMessage?: boolean
}): Promise<boolean> {
  const conversation = await agentConversations().findOne(
    withTeamScope({ sessionId: data.sessionId, userId: data.userId }, data.teamId),
  )

  if (!conversation) return false
  const transcript = {
    sessionId: data.sessionId,
    userId: data.userId,
    teamId: data.teamId,
    title: '',
    firstMessage: conversation.firstMessage || 'New chat',
    messages: data.messages,
    locale: conversation.metadata?.locale ?? data.locale,
    provider: conversation.metadata?.provider ?? data.provider,
    preserveTitle: true,
  }

  const appended = data.requireConversation
    ? await appendTranscriptMessages(transcript, data.requireConversation)
    : await appendTranscriptMessages(transcript)

  if (!appended) return false

  return !data.requireNewMessage || appended.addedCount > 0
}
