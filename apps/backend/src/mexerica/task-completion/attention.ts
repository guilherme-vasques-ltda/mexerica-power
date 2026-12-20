import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { taskShape } from './policy'

import type { TaskCompletionMark } from './policy'
import type { AgentConversation } from '@/lib/agent/db/shared'

export async function clearAutomaticMembers(row: AgentConversation, mark: TaskCompletionMark) {
  if (mark.members.length)
    await agentConversations().updateOne(
      { _id: row._id, 'taskCompletion.mergedAt': mark.mergedAt },
      { $set: { 'taskCompletion.members': [] } },
    )
}

export async function recordTaskRunAttention(
  sessionId: string,
  startedAt: number,
  blocked: boolean,
) {
  if (!Number.isFinite(startedAt) || startedAt <= 0) return
  const at = new Date(startedAt)

  try {
    await agentConversations().updateOne(
      {
        sessionId,
        ...taskShape,
        $or: [
          { taskCompletionAttention: { $exists: false } },
          { 'taskCompletionAttention.at': { $lt: at } },
        ],
      },
      { $set: { taskCompletionAttention: { at, blocked } } },
    )
  } catch (error) {
    logError('agent.task_completion.attention_failed', error)
  }
}
