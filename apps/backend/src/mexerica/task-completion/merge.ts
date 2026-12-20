import { loadLinks } from '@/lib/agent/db/resource-links'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { linkedConversations } from '@/lib/agent/session-resource-lookup'
import { inspectQueuedJob } from '@/lib/agent/thread-queue'
import { logError } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'
import { canonicalGithubDeliveryMessageId } from '@/mexerica/bot-dispatch/resource-batch-guard'

import { clearAutomaticMembers } from './attention'
import {
  activityFilter,
  activityOf,
  isCompletionTask,
  noLocalWork,
  primaryMergedPull,
  sameActivity,
  taskShape,
} from './policy'
import { canAutomaticallySettle, confirmMerge } from './verify'
import { pinnedMembers, workState } from './work'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SessionResource } from '@/lib/agent/session-resources'
import type { ResourceWakeOptions } from '@/mexerica/bot-dispatch/resource-guard'

type Merge = { key: string; state: string; mergedAt?: string }
type Notification = { before: AgentConversation; messageId: string }

async function onlyMergeNotification(
  row: AgentConversation,
  notification: Notification,
  mergedAt: Date,
) {
  const { before, messageId } = notification

  if (
    before.lastActiveAt > mergedAt ||
    (before.transcriptWrittenAt && before.transcriptWrittenAt > mergedAt) ||
    row.messageCount !== before.messageCount + 2 ||
    (row.activitySeq ?? 0) !== (before.activitySeq ?? 0) + 1
  )
    return false
  const messages = await agentMessages()
    .find({ sessionId: row.sessionId, userId: row.userId, index: { $gte: before.messageCount } })
    .sort({ index: 1 })
    .limit(3)
    .toArray()

  return (
    messages.length === 2 &&
    messages[0]?.messageId === messageId &&
    messages[0].role === 'user' &&
    messages[0].metadata?.sender?.type === 'system' &&
    messages[0].metadata.sender.id === 'github' &&
    messages[1]?.role === 'assistant' &&
    !messages[1].turnOrigin
  )
}

async function currentTask(sessionId: string) {
  const row = await agentConversations().findOne({ sessionId, ...taskShape })

  if (row) await loadLinks([row])

  return row
}

async function eligibleMembers(
  row: AgentConversation,
  pull: SessionResource,
  mergedAt: Date,
  now: Date,
) {
  const members = [...new Set([row.userId, ...(row.participantIds ?? [])])]
  const pins = await pinnedMembers(row, members)
  const allowed = await Promise.all(
    members.map(
      async (id) => !pins.has(id) && (await canAutomaticallySettle(row, pull, id, mergedAt, now)),
    ),
  )

  return members.filter((_, index) => allowed[index])
}

export async function settleFromMergedPull(
  sessionId: string,
  merge: Merge,
  deliveryId: string,
  now = new Date(),
  notification?: Notification,
) {
  if (merge.state !== 'merged' || !merge.mergedAt) return
  const mergedAt = new Date(merge.mergedAt)

  if (!Number.isFinite(+mergedAt) || mergedAt > now) return
  const row = await currentTask(sessionId)
  const candidate = primaryMergedPull(row?.linkedResources)

  if (
    !row ||
    !candidate ||
    row.archivedAt ||
    (notification
      ? !(await onlyMergeNotification(row, notification, mergedAt))
      : row.lastActiveAt > mergedAt ||
        !!(row.transcriptWrittenAt && row.transcriptWrittenAt > mergedAt)) ||
    (row.taskCompletion && row.taskCompletion.mergedAt >= mergedAt) ||
    candidate.pull.key !== merge.key ||
    +candidate.mergedAt !== +mergedAt ||
    !(await confirmMerge(row, candidate.pull, mergedAt))
  )
    return
  if (!notification && redisEnabled()) {
    const job = await inspectQueuedJob(canonicalGithubDeliveryMessageId(sessionId, deliveryId))

    if (job.kind !== 'missing') return
  }
  const members = await eligibleMembers(row, candidate.pull, mergedAt, now)

  if (!members.length || (await workState(row)) !== 'clear') return
  const activity = activityOf(row)
  const mark = { mergedAt, resourceId: candidate.pull.id, activity, members }
  const updated = await agentConversations().updateOne(
    {
      sessionId,
      userId: row.userId,
      teamId: row.teamId,
      ...taskShape,
      ...noLocalWork,
      ...activityFilter(activity),
      archivedAt: { $exists: false },
      participantIds: row.participantIds ?? { $exists: false },
      memberSettledAt: row.memberSettledAt ?? { $exists: false },
      memberSnoozedUntil: row.memberSnoozedUntil ?? { $exists: false },
      memberArchivedAt: row.memberArchivedAt ?? { $exists: false },
      taskCompletionNever: row.taskCompletionNever ?? { $exists: false },
      triggerBindingFence: row.triggerBindingFence ?? { $exists: false },
      resourceLinkRevision: row.resourceLinkRevision ?? { $exists: false },
      $or: [
        { 'taskCompletion.mergedAt': { $exists: false } },
        { 'taskCompletion.mergedAt': { $lt: mergedAt } },
      ],
    },
    { $set: { taskCompletion: mark } },
  )

  if (!updated.modifiedCount) return
  const after = await currentTask(sessionId)
  const pull = primaryMergedPull(after?.linkedResources)

  if (
    !after ||
    after.archivedAt ||
    !sameActivity(after, activity) ||
    !pull ||
    pull.pull.id !== mark.resourceId ||
    +pull.mergedAt !== +mark.mergedAt ||
    (await workState(after)) !== 'clear'
  )
    await clearAutomaticMembers(row, mark)
}

export async function settleLinkedTasks(
  merge: Merge | null,
  deliveryId: string,
  options?: ResourceWakeOptions,
) {
  if (options?.skipAll || merge?.state !== 'merged' || !merge.mergedAt) return
  for await (const row of linkedConversations(merge.key)) {
    if (!isCompletionTask(row) || options?.skipSessionIds?.has(row.sessionId)) continue
    await settleFromMergedPull(row.sessionId, merge, deliveryId).catch((error: unknown) => {
      logError('agent.task_completion.merge_failed', error)
    })
  }
}
