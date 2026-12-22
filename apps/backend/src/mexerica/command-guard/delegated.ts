import { getConversationBySessionId } from '@/lib/agent/db'

/**
 * Whether this conversation is a Task another one delegated: its source is set once, by code.
 * Where it is nested now does not count, since that can change.
 */
export async function inDelegatedTask(sessionId: string): Promise<boolean> {
  const conversation = await getConversationBySessionId(sessionId)

  return conversation?.metadata?.source === 'agent.thread'
}
