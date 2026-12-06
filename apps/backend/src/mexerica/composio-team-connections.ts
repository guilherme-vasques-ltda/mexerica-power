import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'

import { COMPOSIO_NAME_PREFIX, composioConnections } from './composio-connections'
import { inMembership, membershipIn, normalizeId, teamMembers } from './composio-departure-marks'
import { liveBindingRows } from './composio-figma-live'

import type { ComposioConnection } from './composio-connections'
import type { ClientSession } from 'mongodb'

export type TeamFlags = { mexericaComposioCatalog: boolean; mexericaComposioTeam?: boolean }

/** Team connections (MEP-96) run only with the catalog and their own switch on. */
export const teamConnectionsOn = (flags: TeamFlags = config.byos) =>
  flags.mexericaComposioCatalog && flags.mexericaComposioTeam === true

type TeamFields = Pick<
  ComposioConnection,
  'space' | 'authorizedBy' | 'membership' | 'memberAllowList' | 'listedAs' | 'orphanedAt'
>
type TeamDoc = Awaited<ReturnType<typeof teamMembers>>

/**
 * Whether a team connection came from a share and whether the reader is who shared it: the
 * reader learns only that, never who it is unless they administer the team.
 */
export function ownershipOf(
  row: Pick<ComposioConnection, 'sharedAt' | keyof TeamFields>,
  userId: string,
) {
  const fromShare = Boolean(row.sharedAt)

  return {
    fromShare,
    viewerIsOwner: fromShare && !row.orphanedAt && row.authorizedBy === normalizeId(userId),
  }
}

/** The member is listed under the team entry they have now, not one that ended. */
function listedNow(doc: TeamDoc, userId: string, row: Partial<TeamFields>) {
  const member = membershipIn(doc, userId)

  return (
    (row.memberAllowList ?? []).includes(userId) &&
    member.state === 'active' &&
    row.listedAs?.[userId] === member.generation
  )
}

/** Who the row lists in the team entry they have now: one who left, even if back, is not there. */
export const listedNowIn = (doc: TeamDoc, row: Partial<TeamFields>) =>
  (row.memberAllowList ?? []).filter((member) => listedNow(doc, member, row))

/**
 * A member's bot reaches a team connection only while the member is listed in the entry they
 * still have in the team, and the administrator who authorized it is still in it with the same
 * entry.
 */
function usableIn(doc: TeamDoc, ownerUserId: string, row: Partial<TeamFields>) {
  if (row.space !== 'team' || row.orphanedAt || !row.authorizedBy) return false
  const owner = normalizeId(ownerUserId)

  if (!listedNow(doc, owner, row)) return false
  const authorizer = membershipIn(doc, row.authorizedBy)

  return authorizer.state === 'active' && inMembership(row, authorizer)
}

/**
 * Who among these people asked to delete their account, done or not, or was marked removed.
 * The request is saved before anything is closed, so it alone already counts.
 */
export async function leavingAmong(userIds: string[], session?: ClientSession) {
  const ids = [...new Set(userIds.map(normalizeId))]

  if (!ids.length) return new Set<string>()
  const requested = await db()
    .collection<{ _id: string }>('account_deletion_requests')
    .find({ _id: { $in: ids } }, { session, projection: { _id: 1 } })
    .toArray()
  const removed = await db()
    .collection<{ _id: string; removedAt?: Date }>('mexerica_composio_members')
    .find({ _id: { $in: ids }, removedAt: { $exists: true } }, { session, projection: { _id: 1 } })
    .toArray()

  return new Set([...requested, ...removed].map((person) => normalizeId(person._id)))
}

/**
 * A person leaving is out at once, whether they authorized the rows or own the bot: the rows
 * stop even while their removal, or the provider, still has to finish.
 */
async function withoutLeaving<T extends Partial<TeamFields>>(ownerUserId: string, rows: T[]) {
  const authorizers = rows.flatMap((row) => (row.authorizedBy ? [row.authorizedBy] : []))
  const gone = await leavingAmong([ownerUserId, ...authorizers])

  if (gone.has(normalizeId(ownerUserId))) return []

  return rows.filter((row) => !gone.has(normalizeId(row.authorizedBy ?? '')))
}

/** Read fresh on every call, the switch included: off never widens what a bot reaches. */
export async function teamRowUsable(teamId: string, ownerUserId: string, row: Partial<TeamFields>) {
  return (
    teamConnectionsOn() &&
    usableIn(await teamMembers(teamId), ownerUserId, row) &&
    (await withoutLeaving(ownerUserId, [row])).length === 1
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

  return withoutLeaving(
    userId,
    await liveBindingRows(
      rows.filter((row) => usableIn(doc, userId, row)),
      userId,
    ),
  )
}

/** One team connection this member's bots may use now, or null. */
export async function listedTeamConnection(teamId: string, userId: string, id: string) {
  if (!teamConnectionsOn() || !ObjectId.isValid(id)) return null
  const row = await composioConnections().findOne({
    _id: new ObjectId(id),
    ...listedRows(teamId, userId),
  })

  return row &&
    (await teamRowUsable(teamId, userId, row)) &&
    (await liveBindingRows([row], userId)).length === 1
    ? row
    : null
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
          projection: {
            serviceName: 1,
            identity: 1,
            createdAt: 1,
            memberAllowList: 1,
            listedAs: 1,
            authorizedBy: 1,
            teamId: 1,
            migratedFrom: 1,
            migratedName: 1,
            composioAccountId: 1,
          },
          sort: { createdAt: 1 },
        },
      )
      .toArray()
      .then((rows) => liveBindingRows(rows))
  const label = (await load())[0]?.serviceName ?? toolkit

  return {
    label,
    load: async () => {
      const rows = await load()
      const doc = admin ? null : await teamMembers(team)
      // Someone leaving sees no name, and no member sees one whose administrator is leaving.
      const leaving = await leavingAmong([
        user,
        ...rows.flatMap((row) => (row.authorizedBy ? [row.authorizedBy] : [])),
      ])
      const seen = (row: (typeof rows)[number]) =>
        !leaving.has(user) &&
        (admin || (listedNow(doc, user, row) && !leaving.has(normalizeId(row.authorizedBy ?? ''))))

      return rows.map((row) => ({
        id: row._id.toHexString(),
        createdAt: row.createdAt,
        fallback: (admin ? row.identity : null) ?? label,
        ...(row.migratedName ? { initial: row.migratedName } : {}),
        visible: seen(row),
        editable: admin && !leaving.has(user),
      }))
    },
  }
}
