import { ObjectId } from 'mongodb'

import { canEditAccess } from '@/lib/byos/access'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { disconnectBinding } from '@/middleware/auth/binding-disconnect'
import { teamByosBindings } from '@/models/team'

import { withTeamRow } from './composio-connection-slots'
import { COMPOSIO_NAME_PREFIX, composioConnections } from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { figmaBindings, isMigratedFigma } from './composio-figma-live'
import { figmaCatalogOn } from './composio-google-toolkits'
import { queueRevocation } from './composio-revocation-queue'
import { composioTeamNameSource } from './composio-team-connections'
import { catalogConnectionKey } from './connection-policy'
import { closeConnectionPolicies } from './connection-policy-store'
import { connectionNames } from './connection-names'
import { pullNames } from './team-data/sign-in-erasure'

import type { ComposioConnection } from './composio-connections'
import type { ConnectionRename } from './connection-names'
import type { FigmaIntegrationBinding } from '@/models/bindings-integrations'
import type { Context } from 'hono'
import type { ClientSession } from 'mongodb'

export const FIGMA_MIGRATION_ACTOR = 'figma-catalog-migration'

export const nameStates = () =>
  db().collection<{
    _id: string
    entries: { id: string; name: string | null; number: number | null; revision: number }[]
  }>('mexerica_connection_names')

/** Whether a binding or another row still holds the account, so revoking it would cut that one off. */
async function accountHeld(
  team: string,
  accountId: string,
  rowId: ObjectId | null,
  session: ClientSession,
) {
  const bindings = [...(await figmaBindings(team, session)).values()]

  if (bindings.some((binding) => binding.composioAccountId === accountId)) return true

  return (
    (await composioConnections().countDocuments(
      { composioAccountId: accountId, ...(rowId ? { _id: { $ne: rowId } } : {}) },
      { session },
    )) > 0
  )
}

const movedFrom = (team: string, bindingId: ObjectId) => ({
  teamId: team,
  'migratedFrom.kind': 'figma' as const,
  'migratedFrom.id': bindingId,
})

/** In the team's transaction, the moved row of a binding that is gone, as below. */
async function forgetRow(team: string, bindingId: ObjectId, session: ClientSession) {
  const row = await composioConnections().findOne(movedFrom(team, bindingId), { session })

  if (!row || (await figmaBindings(team, session)).has(bindingId.toHexString())) return
  if (!(await accountHeld(team, row.composioAccountId, row._id, session))) {
    await queueRevocation(
      row.composioAccountId,
      { teamId: team, userId: row.authorizedBy ?? '' },
      'migrated_disconnect',
      session,
    )
  }
  await composioConnections().deleteOne({ _id: row._id }, { session })
  await closeConnectionPolicies([catalogConnectionKey(row._id)], FIGMA_MIGRATION_ACTOR, session)
  await pullNames([row._id.toHexString()], session)
}

/** Whether a binding has a moved row; on a failed read, none, as the older route had. */
async function hasMovedRow(team: string, bindingId: ObjectId) {
  try {
    return (
      (await composioConnections().countDocuments(movedFrom(team, bindingId), { limit: 1 })) > 0
    )
  } catch (error) {
    logEvent('warn', 'composio_figma_migration.lookup_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    })

    return false
  }
}

/**
 * Once its binding is gone (the older disconnect, or anything else that pulled it), the moved
 * row goes with its names and its bots' choices, and its account is queued unless something
 * still holds it.
 */
export async function forgetMigratedFigma(teamId: string, bindingId: ObjectId) {
  const team = normalizeId(teamId)

  try {
    if (!(await hasMovedRow(team, bindingId))) return
    await withTeamRow(team, (session) => forgetRow(team, bindingId, session))
  } catch (error) {
    logEvent('warn', 'composio_figma_migration.forget_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/**
 * The older disconnect: the binding goes only while it still holds the account the route read
 * (a reconnect in between wins). With a moved row, that runs in the team's transaction with the
 * row's removal, and the account is returned for the route to delete only when no binding or
 * row still holds it.
 */
export async function disconnectFigmaBinding(
  c: Context,
  teamId: string,
  binding: Pick<FigmaIntegrationBinding, 'id' | 'composioAccountId'>,
) {
  const team = normalizeId(teamId)
  const match = { id: binding.id, composioAccountId: binding.composioAccountId }
  const pull = async (session?: ClientSession) =>
    (await disconnectBinding(c, new ObjectId(team), 'figmaIntegrations', match, session))
      .matchedCount > 0

  if (!(await hasMovedRow(team, binding.id))) {
    return (await pull()) ? binding.composioAccountId : undefined
  }
  let unheld: string | undefined

  await withTeamRow(team, async (session) => {
    unheld = undefined
    if (!(await pull(session))) return
    await forgetRow(team, binding.id, session)
    if (!(await accountHeld(team, binding.composioAccountId, null, session))) {
      unheld = binding.composioAccountId
    }
  })

  return unheld
}

/**
 * In a team connection's removal: a moved row takes its binding along, as the older disconnect
 * takes the row, and only who may disconnect that binding removes it (its owner, if private).
 * A binding reconnected to another account meanwhile stays. Returns whether the row's account
 * is still held elsewhere, so it must not be revoked.
 */
export async function removeFigmaOrigin(
  row: ComposioConnection,
  userId: string,
  session: ClientSession,
) {
  if (!isMigratedFigma(row)) return false
  const team = normalizeId(row.teamId)
  const binding = (await figmaBindings(team, session)).get(row.migratedFrom!.id.toHexString())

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
          figmaIntegrations: { id: binding.id, composioAccountId: binding.composioAccountId },
        },
        $set: { updatedAt: new Date() },
      },
      { session },
    )
    await pullNames([binding.id.toHexString()], session)
  }

  return await accountHeld(team, row.composioAccountId, row._id, session)
}

/**
 * A rename on the older Figma name follows to the moved row, best effort: the older screen
 * never writes the catalog's names itself.
 */
export async function mirrorFigmaRename(teamId: string, userId: string, rename: ConnectionRename) {
  if (!figmaCatalogOn() || !ObjectId.isValid(rename.id)) return
  const team = normalizeId(teamId)
  const row = await composioConnections().findOne(
    { teamId: team, 'migratedFrom.kind': 'figma', 'migratedFrom.id': new ObjectId(rename.id) },
    { projection: { _id: 1 } },
  )
  const service = `${COMPOSIO_NAME_PREFIX}figma`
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
    logEvent('warn', 'composio_figma_migration.rename_failed', {
      reason: error instanceof AppError ? error.code : 'unknown',
    })
  }
}

/**
 * A binding reconnected on the older screen: when it is the same Figma user under the same
 * authorizer, its open row follows the new account; otherwise the row goes, its bots' choices
 * close, and the binding moves again from what it lets now. Returns the bindings to move again.
 */
export async function followReconnects(team: string, session: ClientSession) {
  const bindings = await figmaBindings(team, session)
  const rows = await composioConnections()
    .find({ teamId: team, 'migratedFrom.kind': 'figma' }, { session })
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
    await closeConnectionPolicies([catalogConnectionKey(row._id)], FIGMA_MIGRATION_ACTOR, session)
    await pullNames([row._id.toHexString()], session)
    again.push(bindingId)
  }

  return again
}
