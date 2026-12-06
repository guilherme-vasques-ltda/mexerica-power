import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { COMPOSIO_NAME_PREFIX, composioConnections } from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import { teamCatalogOn } from './composio-google-toolkits'
import { composioTeamNameSource } from './composio-team-connections'
import { connectionNames } from './connection-names'

import type { TeamCatalogKind } from './composio-google-toolkits'
import type { ConnectionRename } from './connection-names'

export const nameStates = () =>
  db().collection<{
    _id: string
    entries: { id: string; name: string | null; number: number | null; revision: number }[]
  }>('mexerica_connection_names')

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
