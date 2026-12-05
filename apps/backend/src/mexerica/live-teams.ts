import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'
import { getTeamMembership } from '@/lib/identity/teams'

/** Whether the team exists and was not deleted. */
export async function teamIsLive(teamId: string) {
  return (
    ObjectId.isValid(teamId) &&
    Boolean(
      await teams().findOne(
        { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
        { projection: { _id: 1 } },
      ),
    )
  )
}

/** Whether a skill scope's team lives, and for a personal scope, its person is still in it. */
export async function skillScopeIsLive(teamId: string, scope: string) {
  const person = /\/users\/([^/]+)/.exec(scope)?.[1]

  return (await teamIsLive(teamId)) && (!person || Boolean(await getTeamMembership(person, teamId)))
}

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
