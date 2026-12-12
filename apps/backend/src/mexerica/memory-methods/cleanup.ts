// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'
import { withTransaction } from '@/lib/db'

import { revokeSelected } from './revoke'
import { decisions } from './store'

const batch = 100
let cursor: string | undefined

export async function sweepPlaybookMethods(): Promise<void> {
  const resolved = resolveRecordsProvider()
  const records = resolved?.provider.records

  if (resolved?.providerId !== 'native' || !records?.retiredPlaybooks) return
  const page = await decisions()
    .find(cursor ? { _id: { $gt: cursor } } : {}, {
      projection: {
        userId: 1,
        teamId: 1,
        source: 1,
        memoryId: 1,
        sourceRevision: 1,
        sourceUpdatedAt: 1,
        revision: 1,
      },
    })
    .sort({ _id: 1 })
    .limit(batch)
    .toArray()
  const stamps = page
    .filter(({ source }) => source === 'playbook')
    .map(({ _id, teamId, memoryId, sourceRevision, sourceUpdatedAt }) => ({
      methodId: _id,
      teamId,
      memoryId,
      sourceRevision,
      sourceUpdatedAt,
    }))

  if (stamps.length) {
    const retired = new Set(await records.retiredPlaybooks(stamps))
    // Match the exact decision seen on this pass. A concurrent reapproval or
    // withdrawal gets its own check next time, as does a newly published version.
    const stale = page
      .filter(({ _id }) => retired.has(_id))
      .map(({ _id, teamId, userId, revision }) => ({ _id, teamId, userId, revision }))

    if (stale.length)
      await withTransaction(async (session) => {
        if (resolveRecordsProvider()?.providerId === 'native')
          await revokeSelected({ source: 'playbook', $or: stale }, session)
      })
  }
  cursor = page.length === batch ? page.at(-1)?._id : undefined
}
