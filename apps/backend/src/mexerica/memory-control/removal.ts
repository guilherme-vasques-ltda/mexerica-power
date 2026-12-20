// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { attributionEvents, attributionScores } from '@/lib/agent/memory-slots/attribution-db'
import { ingestEventSnapshots } from '@/lib/agent/memory-slots/ingest-events'
import { db } from '@/lib/db'

import type { ControlViewer } from '@/lib/agent/memory-slots/types-records'
import type { ClientSession } from 'mongodb'

/** Invalidate all derived material in the same transaction. The original conversation
 * belongs to chat history and is deliberately not rewritten by a memory operation. */
export async function invalidateDerived(
  viewer: ControlViewer,
  session: ClientSession,
  forget: boolean,
) {
  const { userId, teamId, memoryId, scope } = viewer
  const tenant = { teamId, ...(scope === 'personal' ? { userId } : {}) }

  await ingestEventSnapshots().updateMany(
    { ...tenant, provider: 'native', 'saved.id': memoryId },
    { $pull: { saved: { id: memoryId } } },
    { session },
  )
  await db().collection('memory_runtime_preview_activity').deleteMany({ memoryId }, { session })
  if (scope === 'personal') {
    const { revokeMemoryMethods } = await import('@/mexerica/memory-methods/revoke')

    await revokeMemoryMethods(userId, teamId, memoryId, session)
    await db()
      .collection('mexerica_memory_reviews')
      .deleteMany(
        {
          ...tenant,
          ...(forget ? {} : { state: { $ne: 'dismissed' } }),
          $or: [{ memoryId }, { otherId: memoryId }],
        },
        { session },
      )
  }
  if (forget) {
    await attributionEvents().deleteMany(
      { ...tenant, scope, provider: 'native', memoryId },
      { session },
    )
    await attributionScores().deleteMany(
      { provider: 'native', teamId, lineage: memoryId },
      { session },
    )
  }
}
