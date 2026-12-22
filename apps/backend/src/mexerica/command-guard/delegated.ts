import { getConversationBySessionId } from '@/lib/agent/db'

/** Whether this conversation is a Task another one delegated: its source is set once, by code. */
export async function inDelegatedTask(sessionId: string): Promise<boolean> {
  const conversation = await getConversationBySessionId(sessionId)

  return Boolean(conversation?.parentSessionId && conversation.metadata?.source === 'agent.thread')
}
