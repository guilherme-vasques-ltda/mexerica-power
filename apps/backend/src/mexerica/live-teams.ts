import { ObjectId } from 'mongodb'

import { teams, users } from '@/lib/identity/shared'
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

/** A person who still has an account and is still in the team. */
async function stillIn(userId: string, teamId: string) {
  return (
    ObjectId.isValid(userId) &&
    Boolean(await users().findOne({ _id: new ObjectId(userId) }, { projection: { _id: 1 } })) &&
    Boolean(await getTeamMembership(userId, teamId))
  )
}

/**
 * A skill pack notice as it may still be written: none when its team is gone, or, for a personal
 * scope, its person; else only for the people still in the team. Checked right before the write,
 * so a round begun before a deletion never brings anyone back.
 */
export async function liveSkillNotice<
  T extends { teamId: string; scope: string; userIds: string[] },
>(notice: T): Promise<T | null> {
  const person = /\/users\/([^/]+)/.exec(notice.scope)?.[1]

  if (!(await teamIsLive(notice.teamId))) return null
  if (person && !(await stillIn(person, notice.teamId))) return null
  const kept = await Promise.all(notice.userIds.map((userId) => stillIn(userId, notice.teamId)))

  return { ...notice, userIds: notice.userIds.filter((_, at) => kept[at]) }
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

/** Wraps a notice write so it only ever writes what `liveSkillNotice` still allows. */
export const onlyLiveSkillNotices =
  <T extends { teamId: string; scope: string; userIds: string[] }>(
    write: (notice: T) => Promise<void>,
  ) =>
  async (notice: T) => {
    const live = await liveSkillNotice(notice)

    if (live) await write(live)
  }
