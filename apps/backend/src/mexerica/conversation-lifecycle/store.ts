import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import { loops } from '@/mexerica/loops/store'
import { markWikiDueQuietly } from '@/mexerica/projects/wiki/mark'

import { lifecycleOf } from './lifecycle'

import type { ConversationActiveAutomations, ConversationLifecycle } from './contract'
import type { PlannedLifecycleUpdate } from './lifecycle'

type LifecycleProjection = {
  memberSettledAt?: Record<string, Date>
  memberSnoozedUntil?: Record<string, Date>
  memberSnoozeWoke?: Record<string, { reason: 'approval' | 'question' | 'failed'; at: Date }>
}

const lifecycleFields = {
  memberSettledAt: 1,
  memberSnoozedUntil: 1,
  memberSnoozeWoke: 1,
  teamId: 1,
  mexericaProjectId: 1,
  kind: 1,
  avatar: 1,
} as const

/** Applies the user's transition and returns what they now see; null when gone. */
export async function setConversationLifecycle(
  sessionId: string,
  userId: string,
  planned: PlannedLifecycleUpdate,
  now = new Date(),
): Promise<ConversationLifecycle | null> {
  const settled = `memberSettledAt.${userId}`
  const snoozed = `memberSnoozedUntil.${userId}`
  const woke = `memberSnoozeWoke.${userId}`
  const clearAll = { [settled]: '', [snoozed]: '', [woke]: '' }
  let change: Record<string, unknown>

  if (planned.state === 'active') change = { $unset: clearAll }
  else if (planned.state === 'settled')
    change = { $set: { [settled]: now }, $unset: { [snoozed]: '', [woke]: '' } }
  else change = { $set: { [snoozed]: planned.until }, $unset: { [settled]: '', [woke]: '' } }
  const updated = await agentConversations().findOneAndUpdate(
    {
      sessionId,
      $or: [{ userId }, { kind: { $ne: 'channel' }, participantIds: userId }],
    },
    { ...change, $pull: { 'taskCompletion.members': userId } },
    {
      returnDocument: 'after',
      projection: lifecycleFields,
    },
  )

  if (
    planned.state === 'settled' &&
    updated?.teamId &&
    updated.mexericaProjectId &&
    !updated.kind &&
    !updated.avatar
  )
    await markWikiDueQuietly(updated.teamId, updated.mexericaProjectId, 'work', now)

  return updated ? lifecycleOf(updated as LifecycleProjection, userId, now) : null
}

/** A person's new message brings the conversation back to active for them alone. */
export async function clearMemberLifecycleOnMessage(
  sessionId: string,
  userId: string,
): Promise<void> {
  const settled = `memberSettledAt.${userId}`
  const snoozed = `memberSnoozedUntil.${userId}`
  const woke = `memberSnoozeWoke.${userId}`

  try {
    await agentConversations().updateOne(
      {
        sessionId,
        $or: [
          { [settled]: { $exists: true } },
          { [snoozed]: { $exists: true } },
          { [woke]: { $exists: true } },
          { 'taskCompletion.members': userId },
        ],
      },
      {
        $unset: { [settled]: '', [snoozed]: '', [woke]: '' },
        $pull: { 'taskCompletion.members': userId },
      },
    )
  } catch (err) {
    logError('mexerica.conversation_lifecycle.clear_failed', err, { session_id: sessionId })
  }
}

/** Loops and enabled triggers that keep working on this conversation. */
export async function activeAutomationsForConversation(
  sessionId: string,
): Promise<ConversationActiveAutomations> {
  const [loopCount, triggerCount] = await Promise.all([
    loops().countDocuments({ sessionId, status: 'active' }),
    agentTriggers().countDocuments({
      targetSessionId: sessionId,
      enabled: true,
      ...liveTriggerShapeFilter,
    }),
  ])

  return { loops: loopCount, triggers: triggerCount }
}
