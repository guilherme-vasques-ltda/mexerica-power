import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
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

/** Of these people, those whose account erasure is not final: nothing is written again for them. */
export async function notErased(userIds: string[]) {
  const final = await db()
    .collection<{ _id: string }>('mexerica_data_erasures')
    .find(
      { _id: { $in: userIds.map((userId) => `account:${userId}`) }, erasedAt: { $exists: true } },
      { projection: { _id: 1 } },
    )
    .toArray()
  const erased = new Set(final.map((row) => row._id.slice('account:'.length)))

  return userIds.filter((userId) => !erased.has(userId))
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

type SkillNotice = {
  _id: string
  teamId: string
  scope: string
  userIds: string[]
  seenBy?: string[]
}

const skillNotices = () => db().collection<SkillNotice>('mexerica_skill_pack_updates')

const named = (notice: SkillNotice) => [...new Set([...notice.userIds, ...(notice.seenBy ?? [])])]

/** Removes the whole notice, or only the people `gone` from it. */
async function drop(notice: SkillNotice, gone: string[] | 'all') {
  if (gone === 'all') await skillNotices().deleteOne({ _id: notice._id })
  else if (gone.length)
    await skillNotices().updateOne({ _id: notice._id }, {
      $pull: { userIds: { $in: gone }, seenBy: { $in: gone } },
    } as never)
}

/** Takes back from a written notice what `liveSkillNotice` no longer allows, for anyone it names. */
async function takeBack(notice: SkillNotice) {
  const people = named(notice)
  const still = await liveSkillNotice({ ...notice, userIds: people })

  await drop(notice, still ? people.filter((userId) => !still.userIds.includes(userId)) : 'all')
}

/** Within a deleted team's 30 days its notices stay, but nothing of an account already gone. */
async function takeBackGone(notice: SkillNotice) {
  const person = /\/users\/([^/]+)/.exec(notice.scope)?.[1]
  const gone: string[] = []

  for (const userId of new Set([...named(notice), ...(person ? [person] : [])])) {
    const found =
      ObjectId.isValid(userId) &&
      (await users().findOne({ _id: new ObjectId(userId) }, { projection: { _id: 1 } }))

    if (!found) gone.push(userId)
  }
  await drop(notice, person && gone.includes(person) ? 'all' : gone)
}

/**
 * Wraps a notice write so it only ever keeps what `liveSkillNotice` still allows. The check runs
 * again after the write and takes back what a deletion made meanwhile: a write that lands after an
 * erasure always sees that the team or the person is gone, since both are gone before it runs.
 * A writer stopped between the two leaves it to `sweepSkillNotices`, on the next erasure pass.
 */
export const onlyLiveSkillNotices =
  <T extends SkillNotice>(write: (notice: T) => Promise<void>) =>
  async (notice: T) => {
    const live = await liveSkillNotice(notice)

    if (!live) return
    await write(live)
    await takeBack(live)
  }

/**
 * Takes back every notice a stopped writer left for a person gone, or for a team deleted before
 * `deletedBefore` (its 30 days over); a team still within them keeps its notices until then,
 * except what names an account already gone.
 */
export async function sweepSkillNotices(deletedBefore: Date) {
  const notices = skillNotices().find(
    {},
    { projection: { teamId: 1, scope: 1, userIds: 1, seenBy: 1 } },
  )

  for await (const notice of notices) {
    const team = ObjectId.isValid(notice.teamId)
      ? await teams().findOne(
          { _id: new ObjectId(notice.teamId) },
          { projection: { deletedAt: 1 } },
        )
      : null
    const deletedAt = (team as { deletedAt?: Date } | null)?.deletedAt

    await (!deletedAt || deletedAt < deletedBefore ? takeBack(notice) : takeBackGone(notice))
  }
}
