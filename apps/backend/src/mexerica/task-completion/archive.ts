import { archiveUpdate } from '@/lib/agent/db/archive'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { activityFilter, activityOf, noLocalWork, primaryMergedPull } from './policy'
import { originalAutomaticArchive, restoreAutomaticArchive } from './restore'
import { pinnedMembers, workState } from './work'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter } from 'mongodb'

async function protection(row: AgentConversation, now: Date) {
  if (
    row.taskCompletion?.members.length ||
    Object.values(row.memberSnoozedUntil ?? {}).some((at) => at > now) ||
    row.linkedResources?.some(
      (resource) =>
        resource.kind !== 'issue' &&
        resource.provider !== 'linear' &&
        (resource.state !== 'merged' ||
          resource.health ||
          resource.draft ||
          (resource.watch?.enabled && resource.watch.status !== 'green')),
    ) ||
    (await pinnedMembers(row, [row.userId, ...(row.participantIds ?? [])])).size
  )
    return 'blocked'

  return workState(row)
}

async function canArchive(row: AgentConversation, now: Date) {
  const pull = primaryMergedPull(row.linkedResources)
  const hasPull = row.linkedResources?.some(
    (link) => link.kind !== 'issue' && link.provider !== 'linear',
  )

  if (hasPull && !pull) return false
  if (pull) {
    const { confirmMerge } = await import('./verify')

    if (!(await confirmMerge(row, pull.pull, pull.mergedAt))) return false
  }

  if ((await protection(row, now)) !== 'clear') return false

  return Boolean(
    await agentConversations().findOne(
      {
        _id: row._id,
        archivedAt: row.archivedAt ?? { $exists: false },
        claudeCodePreview: row.claudeCodePreview ?? { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
  )
}

export async function recoverProtectedAutoArchives(
  scope: Filter<AgentConversation>,
  now = new Date(),
) {
  const candidates = agentConversations()
    .find({
      $and: [originalAutomaticArchive, scope],
    })
    .batchSize(100)

  for await (const row of candidates) {
    try {
      await loadLinks([row])
      if ((await protection(row, now)) !== 'clear') await restoreAutomaticArchive(row, now)
    } catch (error) {
      logError('agent.conversation_auto_archive.recovery_failed', error)
    }
  }
}

export async function safelyArchiveIdle(filter: Filter<AgentConversation>, now: Date) {
  let archived = 0

  for await (const row of agentConversations().find(filter).batchSize(100)) {
    let tentative: AgentConversation | undefined

    try {
      await loadLinks([row])
      if (!(await canArchive(row, now))) continue
      const updated = await agentConversations().updateOne(
        {
          ...filter,
          _id: row._id,
          ...noLocalWork,
          ...activityFilter(activityOf(row)),
          memberSnoozedUntil: row.memberSnoozedUntil ?? { $exists: false },
          'taskCompletion.members.0': { $exists: false },
          resourceLinkRevision: row.resourceLinkRevision ?? { $exists: false },
          triggerBindingFence: row.triggerBindingFence ?? { $exists: false },
        },
        archiveUpdate(now, { source: 'auto_archive' }),
      )

      if (!updated.modifiedCount) continue
      tentative = { ...row, archivedAt: now }
      const current = await agentConversations().findOne({ _id: row._id })

      if (!current || !current.archivedAt) continue
      await loadLinks([current])
      if (await canArchive(current, now)) archived += 1
      else await restoreAutomaticArchive(current, now)
    } catch (error) {
      if (tentative) await restoreAutomaticArchive(tentative, now)
      logError('agent.conversation_auto_archive.revalidation_failed', error)
    }
  }

  return archived
}
