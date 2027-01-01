import { agentConversations } from './shared'

/** A person's Stop, kept for a prompt the runtime has not had: it never hears of the Stop. */
export async function markConversationStopped(userId: string, sessionId: string): Promise<void> {
  await agentConversations().updateOne({ userId, sessionId }, { $set: { stoppedAt: new Date() } })
}

export async function conversationStoppedSince(sessionId: string, since: Date): Promise<boolean> {
  return Boolean(
    await agentConversations().findOne(
      { sessionId, stoppedAt: { $gte: since } },
      { projection: { _id: 1 } },
    ),
  )
}
