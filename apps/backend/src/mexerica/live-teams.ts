import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

/** The rows whose team was not deleted. */
export async function inLiveTeams<T extends { teamId: string }>(rows: T[]) {
  const ids = [...new Set(rows.map((row) => row.teamId))].filter((id) => ObjectId.isValid(id))
  const deleted = new Set(
    (
      await teams()
        .find(
          { _id: { $in: ids.map((id) => new ObjectId(id)) }, deletedAt: { $exists: true } },
          { projection: { _id: 1 } },
        )
        .toArray()
    ).map((team) => team._id.toHexString()),
  )

  return rows.filter((row) => !deleted.has(row.teamId))
}
