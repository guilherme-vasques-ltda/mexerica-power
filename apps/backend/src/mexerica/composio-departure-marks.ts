import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { ClientSession, CollationOptions } from 'mongodb'

export type DepartureVia = 'team_leave' | 'team_removal' | 'team_deleted' | 'reconcile'

type Departure = {
  _id: string
  teamId: string
  userId: string
  departedAt: Date
  via: DepartureVia
}

/** Ids are compared in one form everywhere: a person or team id in another case is the same one. */
export const normalizeId = (id: string) => id.trim().toLowerCase()

/** Matches a stored id whatever its case, for rows an earlier build saved as it received them. */
export const ANY_CASE: CollationOptions = { locale: 'en', strength: 2 }

export const departureKey = (teamId: string, userId: string) =>
  `${normalizeId(teamId)}:${normalizeId(userId)}`

export const departures = () => db().collection<Departure>('mexerica_composio_departures')

/**
 * Written under the member's lock, in the transaction that removes the pair's connections. Their
 * names go in it too: once a sign-in is gone, nothing says which team its name was in. A team
 * connection the member authorized stays, and so does its name in the team's space.
 */
export async function markDeparted(
  teamId: string,
  userId: string,
  via: DepartureVia,
  session: ClientSession,
) {
  await departures().updateOne(
    { _id: departureKey(teamId, userId) },
    {
      $set: { teamId: normalizeId(teamId), userId: normalizeId(userId), via },
      $max: { departedAt: new Date() },
    },
    { upsert: true, session },
  )
  const ids = (
    await db()
      .collection('mexerica_composio_connections')
      .find(
        { teamId, userId, space: { $ne: 'team' } },
        { session, collation: ANY_CASE, projection: { _id: 1 } },
      )
      .toArray()
  ).map((row) => String(row._id))
  const entry = { id: { $in: ids } }

  if (ids.length)
    await db()
      .collection('mexerica_connection_names')
      .updateMany(
        { entries: { $elemMatch: entry } },
        { $pull: { entries: entry }, $inc: { revision: 1 } } as never,
        { session },
      )
}

type TeamMembers = Pick<NuphosTeamDoc, 'members' | 'deletedAt'>

/**
 * The pair's place in the team's own record. Each join is pushed as a new entry and leaving
 * only marks it, so entries are only ever appended: an entry's position among the person's
 * entries names it (`generation`), whatever the clocks wrote in it. `entries` counts them,
 * so a row that names no entry is only ever bound to one when there is no other it could
 * be. `unknown`: this server has no record of the team.
 */
export type Membership =
  { state: 'active'; generation: number; entries: number } | { state: 'ended' | 'unknown' }

export function membershipIn(doc: TeamMembers | null, userId: string): Membership {
  if (!doc) return { state: 'unknown' }
  const user = normalizeId(userId)
  const mine = doc.members.filter((member) => member.userId.toHexString() === user)
  const generation = doc.deletedAt ? -1 : mine.findIndex((member) => !member.deletedAt)

  return generation < 0 ? { state: 'ended' } : { state: 'active', generation, entries: mine.length }
}

/** A row that names no entry belongs to the current one only when the person has had one. */
export const inMembership = (
  row: { membership?: number },
  current: Extract<Membership, { state: 'active' }>,
) =>
  typeof row.membership === 'number' ? row.membership === current.generation : current.entries === 1

export async function teamMembers(teamId: string, session?: ClientSession) {
  const team = normalizeId(teamId)

  return ObjectId.isValid(team)
    ? teams().findOne(
        { _id: new ObjectId(team) },
        { projection: { members: 1, deletedAt: 1 }, ...(session ? { session } : {}) },
      )
    : null
}

/**
 * Whether a row may be used now: it belongs to the member's current entry in the team,
 * read fresh from the team's record. Without that record nothing is usable, as the token
 * check already refuses every catalog action of a team this server has no record of.
 */
export async function currentMembership(teamId: string, userId: string) {
  const membership = membershipIn(await teamMembers(teamId), userId)

  return (row: { membership?: number }) =>
    membership.state === 'active' && inMembership(row, membership)
}

/** Only a team this server has no record of falls back to the mark a departure left. */
export async function pairMembership(teamId: string, userId: string, session: ClientSession) {
  const membership = membershipIn(await teamMembers(teamId, session), userId)

  if (membership.state !== 'unknown') return membership
  const mark = await departures().findOne({ _id: departureKey(teamId, userId) }, { session })

  return mark ? ({ state: 'ended' } as const) : membership
}

/**
 * The pair's rows of a membership that is over: all of them with no current membership,
 * else every row of another entry. A row from before this version names no entry; once
 * the person has had more than one, its date cannot safely tell which, so it goes too.
 */
export const endedRows = (teamId: string, userId: string, membership: Membership) => {
  const pair = { teamId, userId }

  if (membership.state !== 'active') return { connections: pair, pending: pair }
  const { generation, entries } = membership
  const ended = {
    ...pair,
    $or: [
      { membership: { $exists: true, $ne: generation } },
      ...(entries > 1 ? [{ membership: { $exists: false } }] : []),
    ],
  }

  return { connections: ended, pending: ended }
}

/** The team connections a person authorized, under the same membership conditions. */
export const authorized = <T extends { userId: string }>({ userId, ...rest }: T) => ({
  ...rest,
  authorizedBy: userId,
})

/** Rows from before this version, while the person has had only the current entry. */
export const unboundRows = (teamId: string, userId: string, membership: Membership) =>
  membership.state === 'active' && membership.entries === 1
    ? { teamId, userId, membership: { $exists: false }, cancelled: { $ne: true } }
    : undefined
