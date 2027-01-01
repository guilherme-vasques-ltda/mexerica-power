// A kept answer someone else wrote is outside text, and the question it met leaves no step in the
// transcript (see not-asked.ts). So the conversation records when such text last reached the Agent.
import { agentConversations } from '@/lib/agent/db/shared'

// Typed loosely: the field is Mexerica's own on the upstream conversation.
const FIELD = 'mexericaOthersAnswerAt'

export async function markOthersAnswer(sessionId: string): Promise<void> {
  const { matchedCount } = await agentConversations().updateOne(
    { sessionId },
    { $max: { [FIELD]: new Date() } },
  )

  if (!matchedCount) throw new Error('No conversation to record a kept answer on')
}

export async function tookOthersAnswer(sessionId: string, since: Date): Promise<boolean> {
  const found = await agentConversations().findOne(
    { sessionId, [FIELD]: { $gte: since } },
    { projection: { _id: 1 } },
  )

  return found !== null
}
