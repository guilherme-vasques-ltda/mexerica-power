import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'

import { lastReceived } from './received-output'
import { noteSaved } from './saved-output'

/** Runs one save of a conversation and notes that all heard until it began is stored. */
export async function savingOutput<T>(
  teamId: string,
  conversationId: string,
  save: () => Promise<T>,
): Promise<T> {
  const session = sessionsByConversation.get(`${teamId}:${conversationId}`)
  const heard = session && lastReceived(session.openabSessionId)
  const saved = await save()

  if (session && heard) await noteSaved(session.openabSessionId, heard)

  return saved
}
