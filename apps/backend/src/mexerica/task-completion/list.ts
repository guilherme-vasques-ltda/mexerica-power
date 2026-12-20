import { after } from '@/lib/agent/db/conversations-cursor'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { recoverProtectedAutoArchives } from './archive'
import { verifiedAutomaticCompletion } from './verify'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ConversationLifecycleState } from '@/mexerica/conversation-lifecycle/contract'
import type { WithId } from 'mongodb'

export async function keepInLifecycle<T extends AgentConversation>(
  rows: T[],
  state: ConversationLifecycleState | undefined,
  userId: string,
): Promise<T[]> {
  if (state !== 'settled' && state !== 'active') return rows
  const candidates = rows.filter(
    (row) => row.taskCompletion?.members.includes(userId) && !row.memberSettledAt?.[userId],
  )

  await loadLinks(candidates)
  const settled = new Set<string>()

  await Promise.all(
    candidates.map(async (row) => {
      if (await verifiedAutomaticCompletion(row, userId)) settled.add(row.sessionId)
    }),
  )

  return rows.filter(
    (row) =>
      (state === 'settled') ===
      Boolean(row.memberSettledAt?.[userId] || settled.has(row.sessionId)),
  )
}

export async function findLifecyclePage(
  match: Record<string, unknown>,
  field: string,
  size: number,
  state: ConversationLifecycleState | undefined,
  userId: string,
): Promise<WithId<AgentConversation>[]> {
  if (state === 'active' && typeof match.teamId === 'string')
    await recoverProtectedAutoArchives({
      teamId: match.teamId,
      $or: [{ userId }, { participantIds: userId }],
    }).catch((error: unknown) => {
      logError('agent.task_completion.archive_recovery_failed', error)
    })
  const page: WithId<AgentConversation>[] = []
  let filter = match

  while (page.length < size) {
    const rows = await agentConversations()
      .find(filter)
      .sort({ [field]: -1, _id: -1 })
      .limit(size)
      .toArray()

    page.push(...(await keepInLifecycle(rows, state, userId)))
    const last = rows.at(-1)
    const time = last?.[field as keyof AgentConversation]

    if (!last || rows.length < size || !(time instanceof Date)) break
    filter = after(match, field, { time, id: last._id })
  }

  return page.slice(0, size)
}

export const taskCompletionListing = { findLifecyclePage, keepInLifecycle }
export type TaskCompletionListing = typeof taskCompletionListing
