import { ObjectId } from 'mongodb'

import { canEditAccess } from '@/lib/byos/access'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { teamByosBindings } from '@/models/team'

import { withTeamRow } from './composio-connection-slots'
import { COMPOSIO_NAME_PREFIX, composioConnections } from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { movedBindingKind, teamBindings } from './composio-figma-live'
import { TEAM_CATALOG_SERVICES, teamCatalogOn } from './composio-google-toolkits'
import { queueRevocation } from './composio-revocation-queue'
import { composioTeamNameSource } from './composio-team-connections'
import { catalogConnectionKey } from './connection-policy'
import { closeConnectionPolicies } from './connection-policy-store'
import { connectionNames } from './connection-names'
import { pullNames } from './team-data/sign-in-erasure'

import type { ComposioConnection } from './composio-connections'
import type { TeamCatalogKind } from './composio-google-toolkits'
import type { ConnectionRename } from './connection-names'
import type { ClientSession } from 'mongodb'

/** Who closes or opens a bot's choice when a team binding moves: `figma-catalog-migration`, … */
export const migrationActor = (kind: TeamCatalogKind) => `${kind}-catalog-migration`

export const FIGMA_MIGRATION_ACTOR = migrationActor('figma')

export const nameStates = () =>
  db().collection<{
    _id: string
    entries: { id: string; name: string | null; number: number | null; revision: number }[]
  }>('mexerica_connection_names')

/** Whether a binding or another row still holds the account, so revoking it would cut that one off. */
async function accountHeld(
  kind: TeamCatalogKind,
  team: string,
  accountId: string,
  rowId: ObjectId | undefined,
  session: ClientSession,
) {
  const bindings = [...(await teamBindings(kind, team, session)).values()]

  if (bindings.some((binding) => binding.composioAccountId === accountId)) return true

  return (
    (await composioConnections().countDocuments(
      { composioAccountId: accountId, ...(rowId ? { _id: { $ne: rowId } } : {}) },
      { session },
    )) > 0
  )
}

/**
 * Once its binding is gone (the older disconnect, or anything else that pulled it), the moved
 * row goes with its names and its bots' choices, and its account is queued unless something
 * still holds it.
 */
export async function forgetMigratedBinding(
  kind: TeamCatalogKind,
  teamId: string,
  bindingId: ObjectId,
) {
  const team = normalizeId(teamId)
  const moved = { teamId: team, 'migratedFrom.kind': kind, 'migratedFrom.id': bindingId }

  try {
    if (!(await composioConnections().countDocuments(moved, { limit: 1 }))) return
    await withTeamRow(team, async (session) => {
      const row = await composioConnections().findOne(moved, { session })

      if (!row || (await teamBindings(kind, team, session)).has(bindingId.toHexString())) return
      if (!(await accountHeld(kind, team, row.composioAccountId, row._id, session))) {
        await queueRevocation(
          row.composioAccountId,
          { teamId: team, userId: row.authorizedBy ?? '' },
          'migrated_disconnect',
          session,
        )
      }
      await composioConnections().deleteOne({ _id: row._id }, { session })
      await closeConnectionPolicies([catalogConnectionKey(row._id)], migrationActor(kind), session)
      await pullNames([row._id.toHexString()], session)
    })
  } catch (error) {
    logEvent('warn', `composio_${kind}_migration.forget_failed`, {
      reason: error instanceof Error ? error.name : 'unknown',
    })
  }
}

export const forgetMigratedFigma = (teamId: string, bindingId: ObjectId) =>
  forgetMigratedBinding('figma', teamId, bindingId)

/** An older disconnect that pulled nothing: the binding still there holds another account now. */
export async function refuseReconnected(
  kind: TeamCatalogKind,
  teamId: ObjectId,
  bindingId: ObjectId,
) {
  const kept = await teamByosBindings().countDocuments({
    _id: teamId,
    [`${TEAM_CATALOG_SERVICES[kind].bindings}.id`]: bindingId,
  })

  if (kept) {
    throw new AppError(
      409,
      'binding_reconnected',
      'This connection was reconnected while you were disconnecting it. Reload and try again.',
    )
  }
}

/**
 * The older disconnect, once it pulled the binding with the account it read: the moved row goes,
 * and the account may be revoked only when no binding or catalog row still holds it, read under
 * the team's lock. A failed read keeps the account while the switch is on; off, nothing on the
 * catalog reaches it, so the older route revokes as it always did.
 */
export async function revocableOnDisconnect(
  kind: TeamCatalogKind,
  teamId: string,
  bindingId: ObjectId,
  accountId: string,
) {
  const team = normalizeId(teamId)
  let held = true

  await forgetMigratedBinding(kind, team, bindingId)
  try {
    await withTeamRow(team, async (session) => {
      held = await accountHeld(kind, team, accountId, undefined, session)
    })
  } catch (error) {
    logEvent('warn', `composio_${kind}_migration.held_check_failed`, {
      reason: error instanceof Error ? error.name : 'unknown',
    })

    return !teamCatalogOn(kind)
  }

  return !held
}

/**
 * In a team connection's removal: a moved row takes its binding along, as the older disconnect
 * takes the row, and only who may disconnect that binding removes it (its owner, if private).
 * A binding reconnected to another account meanwhile stays. Returns whether the row's account
 * is still held elsewhere, so it must not be revoked.
 */
export async function removeBindingOrigin(
  row: ComposioConnection,
  userId: string,
  session: ClientSession,
) {
  const kind = movedBindingKind(row)

  if (!kind) return false
  const team = normalizeId(row.teamId)
  const binding = (await teamBindings(kind, team, session)).get(row.migratedFrom!.id.toHexString())

  if (binding && !canEditAccess(binding.access, normalizeId(userId), 'ADMINISTRATOR')) {
    throw new AppError(
      403,
      'binding_private',
      "Only its owner can disconnect another member's private binding",
    )
  }
  if (binding?.composioAccountId === row.composioAccountId) {
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      {
        $pull: {
          [TEAM_CATALOG_SERVICES[kind].bindings]: {
            id: binding.id,
            composioAccountId: binding.composioAccountId,
          },
        },
        $set: { updatedAt: new Date() },
      },
      { session },
    )
    await pullNames([binding.id.toHexString()], session)
  }

  return await accountHeld(kind, team, row.composioAccountId, row._id, session)
}

export const removeFigmaOrigin = removeBindingOrigin

/**
 * A rename on the older Figma or Trello name follows to the moved row, best effort: the older
 * screen never writes the catalog's names itself.
 */
export async function mirrorBindingRename(
  kind: TeamCatalogKind,
  teamId: string,
  userId: string,
  rename: ConnectionRename,
) {
  if (!teamCatalogOn(kind) || !ObjectId.isValid(rename.id)) return
  const team = normalizeId(teamId)
  const row = await composioConnections().findOne(
    { teamId: team, 'migratedFrom.kind': kind, 'migratedFrom.id': new ObjectId(rename.id) },
    { projection: { _id: 1 } },
  )
  const service = `${COMPOSIO_NAME_PREFIX}${kind}`
  const source = row && (await composioTeamNameSource(service, team, userId, 'ADMINISTRATOR'))

  if (!row || !source) return
  const scope = `team:${team}:shared:${service}`
  const id = row._id.toHexString()

  try {
    await connectionNames(scope, source.label, source.load)
    const state = await nameStates().findOne({ _id: scope }, { projection: { entries: 1 } })
    const revision = state?.entries.find((entry) => entry.id === id)?.revision ?? 0

    await connectionNames(scope, source.label, source.load, { id, name: rename.name, revision })
  } catch (error) {
    logEvent('warn', `composio_${kind}_migration.rename_failed`, {
      reason: error instanceof AppError ? error.code : 'unknown',
    })
  }
}

export const mirrorFigmaRename = (teamId: string, userId: string, rename: ConnectionRename) =>
  mirrorBindingRename('figma', teamId, userId, rename)

/**
 * A binding reconnected on the older screen: when it is the same provider user under the same
 * authorizer, its open row follows the new account; otherwise the row goes, its bots' choices
 * close, and the binding moves again from what it lets now. Returns the bindings to move again.
 */
export async function followReconnects(
  kind: TeamCatalogKind,
  team: string,
  session: ClientSession,
) {
  const bindings = await teamBindings(kind, team, session)
  const rows = await composioConnections()
    .find({ teamId: team, 'migratedFrom.kind': kind }, { session })
    .toArray()
  const again: string[] = []

  for (const row of rows) {
    const bindingId = row.migratedFrom!.id.toHexString()
    const binding = bindings.get(bindingId)

    if (!binding || binding.composioAccountId === row.composioAccountId) continue
    const follows =
      !row.orphanedAt &&
      binding.composioUserId === row.composioUserId &&
      normalizeId(binding.authorizedBy) === row.authorizedBy &&
      !(await composioConnections().countDocuments(
        { composioAccountId: binding.composioAccountId },
        { session },
      ))

    if (follows) {
      await composioConnections().updateOne(
        { _id: row._id, composioAccountId: row.composioAccountId },
        { $set: { composioAccountId: binding.composioAccountId, updatedAt: new Date() } },
        { session },
      )
      continue
    }
    await composioConnections().deleteOne({ _id: row._id }, { session })
    await closeConnectionPolicies([catalogConnectionKey(row._id)], migrationActor(kind), session)
    await pullNames([row._id.toHexString()], session)
    again.push(bindingId)
  }

  return again
}
