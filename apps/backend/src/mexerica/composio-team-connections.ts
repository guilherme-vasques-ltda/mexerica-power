import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'

import { COMPOSIO_NAME_PREFIX, composioConnections } from './composio-connections'
import { inMembership, membershipIn, normalizeId, teamMembers } from './composio-departure-marks'

import type { ComposioConnection } from './composio-connections'

export type TeamFlags = { mexericaComposioCatalog: boolean; mexericaComposioTeam?: boolean }

/** Team connections (MEP-96) run only with the catalog and their own switch on. */
export const teamConnectionsOn = (flags: TeamFlags = config.byos) =>
  flags.mexericaComposioCatalog && flags.mexericaComposioTeam === true

type TeamFields = Pick<
  ComposioConnection,
  'space' | 'authorizedBy' | 'membership' | 'memberAllowList' | 'orphanedAt'
>
type TeamDoc = Awaited<ReturnType<typeof teamMembers>>

/**
 * A member's bot reaches a team connection only while the member is listed and still in the
 * team, and the administrator who authorized it is still in it with the same entry.
 */
function usableIn(doc: TeamDoc, ownerUserId: string, row: Partial<TeamFields>) {
  if (row.space !== 'team' || row.orphanedAt || !row.authorizedBy) return false
  const owner = normalizeId(ownerUserId)

  if (!(row.memberAllowList ?? []).includes(owner)) return false
  const member = membershipIn(doc, owner)
  const authorizer = membershipIn(doc, row.authorizedBy)

  return member.state === 'active' && authorizer.state === 'active' && inMembership(row, authorizer)
}

/**
 * An administrator who asked to delete their account is out at once: the rows they authorized
 * stop even while their removal, or the provider, still has to finish.
 */
async function withoutRemovedAuthorizers<T extends Partial<TeamFields>>(rows: T[]) {
  const ids = [
    ...new Set(rows.flatMap((row) => (row.authorizedBy ? [normalizeId(row.authorizedBy)] : []))),
  ]

  if (!ids.length) return rows
  const removed = await db()
    .collection<{ _id: string; removedAt?: Date }>('mexerica_composio_members')
    .find({ _id: { $in: ids }, removedAt: { $exists: true } }, { projection: { _id: 1 } })
    .toArray()
  const gone = new Set(removed.map((member) => member._id))

  return rows.filter((row) => !gone.has(normalizeId(row.authorizedBy ?? '')))
}

/** Read fresh on every call, the switch included: off never widens what a bot reaches. */
export async function teamRowUsable(teamId: string, ownerUserId: string, row: Partial<TeamFields>) {
  return (
    teamConnectionsOn() &&
    usableIn(await teamMembers(teamId), ownerUserId, row) &&
    (await withoutRemovedAuthorizers([row])).length === 1
  )
}

const listedRows = (teamId: string, userId: string) => ({
  teamId: normalizeId(teamId),
  space: 'team' as const,
  memberAllowList: normalizeId(userId),
  orphanedAt: { $exists: false },
})

/** The team connections this member's bots may use now, optionally of one service. */
export async function listedTeamConnections(teamId: string, userId: string, toolkit?: string) {
  if (!teamConnectionsOn()) return []
  const rows = await composioConnections()
    .find({ ...listedRows(teamId, userId), ...(toolkit ? { toolkit } : {}) })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  if (!rows.length) return []
  const doc = await teamMembers(teamId)

  return withoutRemovedAuthorizers(rows.filter((row) => usableIn(doc, userId, row)))
}

/** One team connection this member's bots may use now, or null. */
export async function listedTeamConnection(teamId: string, userId: string, id: string) {
  if (!teamConnectionsOn() || !ObjectId.isValid(id)) return null
  const row = await composioConnections().findOne({
    _id: new ObjectId(id),
    ...listedRows(teamId, userId),
  })

  return row && (await teamRowUsable(teamId, userId, row)) ? row : null
}

/**
 * Names and numbers of the team's connections of one service, in the team's space: every
 * one is named there, an administrator sees and renames them all, a member sees only those
 * that list them, and only an administrator sees which account each one is.
 */
export async function composioTeamNameSource(
  service: string,
  teamId: string,
  userId: string,
  role: string | undefined,
) {
  if (!service.startsWith(COMPOSIO_NAME_PREFIX) || !teamConnectionsOn()) return
  const toolkit = service.slice(COMPOSIO_NAME_PREFIX.length)
  const team = normalizeId(teamId)
  const user = normalizeId(userId)
  const admin = role === 'ADMINISTRATOR'
  const load = () =>
    composioConnections()
      .find(
        { teamId: team, space: 'team', toolkit },
        {
          projection: { serviceName: 1, identity: 1, createdAt: 1, memberAllowList: 1 },
          sort: { createdAt: 1 },
        },
      )
      .toArray()
  const label = (await load())[0]?.serviceName ?? toolkit

  return {
    label,
    load: async () =>
      (await load()).map(({ _id, identity, createdAt, memberAllowList }) => ({
        id: _id.toHexString(),
        createdAt,
        fallback: (admin ? identity : null) ?? label,
        visible: admin || (memberAllowList ?? []).includes(user),
        editable: admin,
      })),
  }
}
