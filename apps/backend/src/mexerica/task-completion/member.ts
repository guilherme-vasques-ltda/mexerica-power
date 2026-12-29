import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { TASK_COMPLETION_ACTIONS } from './contract'
import { isCompletionTask, taskShape } from './policy'
import { verifiedAutomaticCompletion } from './verify'

import type { TaskCompletionAction } from './contract'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter, UpdateFilter } from 'mongodb'

export function parseTaskCompletionAction(input: unknown) {
  if (!input || typeof input !== 'object' || !('automaticCompletion' in input)) return null
  const { automaticCompletion, completedAt, ...body } = input as Record<string, unknown>
  const action = TASK_COMPLETION_ACTIONS.find((value) => value === automaticCompletion)
  const mergedAt = typeof completedAt === 'string' ? new Date(completedAt) : undefined

  if (
    !action ||
    Object.keys(body).some((key) => key !== 'teamId') ||
    (action === 'undo' ? !mergedAt || !Number.isFinite(+mergedAt) : completedAt !== undefined)
  )
    throw new AppError(400, 'invalid_request', 'Invalid automatic completion action')

  return { action, mergedAt }
}

export async function updateAutomaticCompletion(
  row: AgentConversation,
  userId: string,
  { action, mergedAt }: { action: TaskCompletionAction; mergedAt?: Date },
) {
  const scope: Filter<AgentConversation> = {
    _id: row._id,
    sessionId: row.sessionId,
    teamId: row.teamId,
    ...taskShape,
    $or: [{ userId }, { participantIds: userId }],
  }
  const remove = { 'taskCompletion.members': userId }
  const change: UpdateFilter<AgentConversation> =
    action === 'never'
      ? { $addToSet: { taskCompletionNever: userId }, $pull: remove }
      : action === 'allow'
        ? { $pull: { taskCompletionNever: userId } }
        : { $pull: remove }

  if (!isCompletionTask(row)) throw new AppError(404, 'not_found', 'Task not found')
  if (action !== 'undo' || (mergedAt && +mergedAt === row.taskCompletion?.mergedAt.getTime()))
    await agentConversations().updateOne(
      { ...scope, ...(action === 'undo' && { 'taskCompletion.mergedAt': mergedAt }) },
      change,
    )
  const updated = await agentConversations().findOne(scope)

  if (!updated) throw new AppError(404, 'not_found', 'Task not found')

  return updated
}

export async function automaticLifecycle(row: AgentConversation, userId: string, recent = false) {
  const never = row.taskCompletionNever?.includes(userId) ?? false
  const completedAt = never ? null : await verifiedAutomaticCompletion(row, userId, recent)

  return completedAt || never ? { completedAt, never } : undefined
}
