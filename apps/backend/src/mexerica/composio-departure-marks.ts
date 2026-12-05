import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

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

/** Written under the member's lock, in the transaction that removes the pair's connections. */
export function markDeparted(
  teamId: string,
  userId: string,
  via: DepartureVia,
  session: ClientSession,
) {
  return departures().updateOne(
    { _id: departureKey(teamId, userId) },
    {
      $set: {
        teamId: normalizeId(teamId),
        userId: normalizeId(userId),
        departedAt: new Date(),
        via,
      },
    },
    { upsert: true, session },
  )
}

/**
 * Read under the member's lock before any connection write: the pair left the team, and has
 * not joined it again since. Joining again is the only way back; any doubt refuses.
 */
export async function pairDeparted(teamId: string, userId: string, session: ClientSession) {
  const mark = await departures().findOne({ _id: departureKey(teamId, userId) }, { session })

  if (!mark) return false
  const team = normalizeId(teamId)
  const user = normalizeId(userId)

  if (!ObjectId.isValid(team) || !ObjectId.isValid(user)) return true
  const doc = await teams().findOne(
    { _id: new ObjectId(team), deletedAt: { $exists: false } },
    { projection: { members: 1 }, session },
  )
  const rejoined = doc?.members.some(
    (member) =>
      !member.deletedAt &&
      member.userId.toHexString() === user &&
      member.joinedAt.getTime() > mark.departedAt.getTime(),
  )

  return !rejoined
}
