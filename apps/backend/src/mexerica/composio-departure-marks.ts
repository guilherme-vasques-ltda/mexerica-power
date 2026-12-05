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
      $set: { teamId: normalizeId(teamId), userId: normalizeId(userId), via },
      $max: { departedAt: new Date() },
    },
    { upsert: true, session },
  )
}

type TeamMembers = Pick<NuphosTeamDoc, 'members' | 'deletedAt'>

/**
 * The membership a departure ends, read from the team's own record, where every join is
 * its own entry and leaving dates it. Everything the pair created up to `at` belongs to a
 * membership that is over. A member who is out, or a team that is gone or unknown, ends
 * all of it now; a member who has already joined again keeps what the current membership
 * created and loses only what came before it, so a late hook never touches the new one.
 */
export function departureCutoff(
  doc: TeamMembers | null,
  userId: string,
  now = new Date(),
): { at: Date; ended: boolean } {
  const user = normalizeId(userId)
  const current = doc?.deletedAt
    ? undefined
    : doc?.members.find((member) => !member.deletedAt && member.userId.toHexString() === user)

  return current
    ? { at: new Date(current.joinedAt.getTime() - 1), ended: false }
    : { at: now, ended: true }
}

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
