import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

/** Which of these teams were deleted, as the ids were given. */
export async function deletedTeams(teamIds: string[]) {
  const ids = [...new Set(teamIds)].filter((id) => ObjectId.isValid(id))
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

  return new Set(ids.filter((id) => deleted.has(id.toLowerCase())))
}
