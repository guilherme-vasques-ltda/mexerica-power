import { closeInputRequestRecord } from '@/lib/agent/db/closed-input-requests'
import { AppError } from '@/lib/errors'

import { chatConnectPublisher } from '../chat-connect-publisher'

import type { PendingAnswer } from '../chat-connect-publisher'
import type { AgentConversation } from '@/lib/agent/db'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'

/**
 * Closes a settings card with the server's words in one step: the card leaves the open requests and
 * the answer its Bot wakes with is left for it, or nothing is written when the card was closed.
 */
export async function concludeSettingsCard(args: {
  sessionId: string
  userId: string
  requestId: string
  pending: PendingAnswer
}): Promise<boolean> {
  const entry: WaitingAnswer = {
    requestId: args.requestId,
    cause: 'offline',
    at: new Date(),
    message: args.pending,
  }
  const closed = await closeInputRequestRecord(
    {
      sessionId: args.sessionId,
      userId: args.userId,
      'inputRequests.id': args.requestId,
      inputRequests: { $elemMatch: { id: args.requestId, status: 'open' } },
    },
    args.requestId,
    'answered',
    undefined,
    undefined,
    {
      resolution: { source: 'mexerica', kind: 'answered' },
      waitingAnswer: entry,
    },
  )

  return Boolean(closed)
}

/** Answers a settings card through the same answer as any other card, closing it as above. */
export async function publishSettingsAnswer(args: {
  conversation: AgentConversation
  requestId: string
  text: string
  userId: string
  teamId: string
}): Promise<void> {
  const publish = chatConnectPublisher()

  if (!publish)
    throw new AppError(
      404,
      'chat_settings_disabled',
      'Changing settings from the chat is not available',
    )
  const { text, conversation, requestId, userId, teamId } = args

  await publish({
    conversation,
    requestId,
    userId,
    teamId,
    answer: async (pending) =>
      (await concludeSettingsCard({
        sessionId: conversation.sessionId,
        userId: conversation.userId,
        requestId,
        pending: pending(text),
      }))
        ? text
        : null,
  })
}
