import { pushArchiveLog } from '@/lib/agent/db/archive-log'
import { agentConversations } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter } from 'mongodb'

export const originalAutomaticArchive: Filter<AgentConversation> = {
  archivedAt: { $exists: true },
  'archiveLog.source': 'auto_archive',
  $expr: {
    $and: [
      { $eq: [{ $arrayElemAt: ['$archiveLog.source', -1] }, 'auto_archive'] },
      { $eq: [{ $arrayElemAt: ['$archiveLog.archived', -1] }, true] },
    ],
  },
}

export async function restoreAutomaticArchive(row: AgentConversation, now: Date) {
  const result = await agentConversations().updateOne(
    {
      ...originalAutomaticArchive,
      _id: row._id,
      archivedAt: row.archivedAt ?? { $exists: true },
      sessionHomeEpoch: row.sessionHomeEpoch ?? { $exists: false },
    },
    {
      $unset: { archivedAt: '', archiveTriggersPendingAt: '' },
      $pull: { archiveHomePendingEpochs: { epoch: row.sessionHomeEpoch ?? 0 } },
      $set: { archiveRestoredAt: now },
      $inc: { sessionHomeEpoch: 1 },
      $push: pushArchiveLog(false, { source: 'auto_archive_recovery' }),
    },
  )

  return result.modifiedCount > 0
}

export async function recoverAutoArchiveForAttention(sessionId: string, now = new Date()) {
  const row = await agentConversations().findOne({ ...originalAutomaticArchive, sessionId })

  if (row) await restoreAutomaticArchive(row, now)
}
