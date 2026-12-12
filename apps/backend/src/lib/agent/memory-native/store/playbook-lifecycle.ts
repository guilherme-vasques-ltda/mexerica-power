// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { teamMemories } from './shared'

import type { PlaybookStamp } from '../../memory-slots/types-records'

// A filtered records.get cannot distinguish deletion from a temporarily hidden
// case. Read only the lifecycle fields, without retrieving cases or instructions.
export async function retiredPlaybooks(stamps: PlaybookStamp[]): Promise<string[]> {
  const valid = stamps.filter(({ memoryId }) => ObjectId.isValid(memoryId))
  const rows = await teamMemories()
    .find(
      { _id: { $in: valid.map(({ memoryId }) => new ObjectId(memoryId)) } },
      {
        projection: { teamId: 1, status: 1, revision: 1, updatedAt: 1 },
      },
    )
    .toArray()
  const byId = new Map(rows.map((row) => [row._id.toHexString(), row]))

  return valid.flatMap(({ memoryId, teamId, methodId, sourceRevision, sourceUpdatedAt }) => {
    const row = byId.get(memoryId.toLowerCase())

    if (!row) return [methodId]
    if (row.teamId !== teamId) return []
    if (row.status === 'superseded' || row.status === 'rejected') return [methodId]
    if (row.status !== 'active') return []
    const revised = Number.isInteger(row.revision) && row.revision !== sourceRevision
    const updated =
      sourceUpdatedAt &&
      row.updatedAt instanceof Date &&
      row.updatedAt.toISOString() !== sourceUpdatedAt

    return revised || updated ? [methodId] : []
  })
}
