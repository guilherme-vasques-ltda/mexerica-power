import { agentConversations } from '@/lib/agent/db/shared'
import { verifiedMergedPull } from '@/lib/agent/github-pull-health'
import { getTeamMembership } from '@/lib/identity'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'

import { completionAllowedSince } from './account'
import { clearAutomaticMembers } from './attention'
import {
  activityFilter,
  isCompletionTask,
  noLocalWork,
  primaryMergedPull,
  sameActivity,
  taskShape,
} from './policy'
import { archivedOrSnoozed, pinnedMembers, workState } from './work'

import type { TaskCompletionMark } from './policy'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { SessionResource } from '@/lib/agent/session-resources'

const activeProofs = new Map<string, Promise<boolean>>()

export async function confirmMerge(row: AgentConversation, pull: SessionResource, mergedAt: Date) {
  const installationId = Number(pull.integrationId)

  if (
    !Number.isSafeInteger(installationId) ||
    installationId <= 0 ||
    !pull.repository ||
    !/^[\w.-]+\/[\w.-]+$/.test(pull.repository) ||
    !pull.number ||
    !Number.isSafeInteger(pull.number) ||
    pull.number <= 0 ||
    !(await resourceCredentialAllowed(row, pull))
  )
    return false
  const key = JSON.stringify([
    installationId,
    pull.repository,
    pull.number,
    pull.resourceId,
    +mergedAt,
  ])
  let pending = activeProofs.get(key)

  if (!pending) {
    pending = verifiedMergedPull(
      installationId,
      pull.repository,
      pull.number,
      pull.resourceId,
      mergedAt,
      AbortSignal.timeout(2_500),
    ).finally(() => activeProofs.delete(key))
    activeProofs.set(key, pending)
  }

  return pending
}

export async function canAutomaticallySettle(
  row: AgentConversation,
  pull: SessionResource,
  userId: string,
  mergedAt: Date,
  now: Date,
) {
  return (
    !!row.teamId &&
    (row.userId === userId || row.participantIds?.includes(userId)) &&
    !row.taskCompletionNever?.includes(userId) &&
    !row.memberSettledAt?.[userId] &&
    !archivedOrSnoozed(row, userId, now) &&
    (await completionAllowedSince(userId, mergedAt)) &&
    !!(await getTeamMembership(userId, row.teamId)) &&
    (await resourceCredentialAllowed(row, pull, userId))
  )
}

export async function verifiedAutomaticCompletion(row: AgentConversation, userId: string) {
  const mark = row.taskCompletion

  if (!mark?.members.includes(userId) || row.archivedAt) return null
  try {
    const current = primaryMergedPull(row.linkedResources)

    if (
      !isCompletionTask(row) ||
      !current ||
      mark.resourceId !== current.pull.id ||
      +mark.mergedAt !== +current.mergedAt ||
      !sameActivity(row, mark.activity)
    ) {
      await clearAutomaticMembers(row, mark)

      return null
    }
    const now = new Date()

    if (
      !(await canAutomaticallySettle(row, current.pull, userId, mark.mergedAt, now)) ||
      (await pinnedMembers(row, [userId])).has(userId)
    )
      return null
    if (!(await confirmMerge(row, current.pull, mark.mergedAt))) {
      await clearAutomaticMembers(row, mark)

      return null
    }
    const work = await workState(row)

    if (work === 'blocked') await clearAutomaticMembers(row, mark)
    if (work !== 'clear') return null
    const present = await agentConversations().findOne(
      {
        _id: row._id,
        ...activityPredicate(mark),
        userId: row.userId,
        teamId: row.teamId,
        'taskCompletion.members': userId,
        resourceLinkRevision: row.resourceLinkRevision ?? { $exists: false },
        memberSnoozedUntil: row.memberSnoozedUntil ?? { $exists: false },
        memberArchivedAt: row.memberArchivedAt ?? { $exists: false },
        participantIds: row.participantIds ?? { $exists: false },
        triggerBindingFence: row.triggerBindingFence ?? { $exists: false },
      },
      { projection: { _id: 1 } },
    )

    return present ? mark.mergedAt.toISOString() : null
  } catch {
    return null
  }
}

function activityPredicate(mark: TaskCompletionMark) {
  return {
    ...taskShape,
    ...noLocalWork,
    ...activityFilter(mark.activity),
    'taskCompletion.mergedAt': mark.mergedAt,
    archivedAt: { $exists: false },
  }
}
