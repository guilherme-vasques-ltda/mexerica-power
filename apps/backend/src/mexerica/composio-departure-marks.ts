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
 * The pair's place in the team's own record. Each join is its own entry, pushed with its
 * `joinedAt` in the same write that adds the member, and leaving only marks that entry; so
 * an entry's `joinedAt` names it, the way an id would. It is compared for equality only,
 * never for order, so replica clocks play no part. `unknown`: this server has no record
 * of the team.
 */
export type Membership = { state: 'active'; since: Date } | { state: 'ended' | 'unknown' }

export function membershipIn(doc: TeamMembers | null, userId: string): Membership {
  if (!doc) return { state: 'unknown' }
  const user = normalizeId(userId)
  const current = doc.deletedAt
    ? undefined
    : doc.members.find((member) => !member.deletedAt && member.userId.toHexString() === user)

  return current ? { state: 'active', since: current.joinedAt } : { state: 'ended' }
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

/** Only a team this server has no record of falls back to the mark a departure left. */
export async function pairMembership(teamId: string, userId: string, session: ClientSession) {
  const membership = membershipIn(await teamMembers(teamId, session), userId)

  if (membership.state !== 'unknown') return membership
  const mark = await departures().findOne({ _id: departureKey(teamId, userId) }, { session })

  return mark ? ({ state: 'ended' } as const) : membership
}
