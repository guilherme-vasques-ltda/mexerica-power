import { personalCredentials } from '@/models/personal-credentials'

import { isMovedBinding, liveBindingRows } from './composio-figma-live'
import { TEAM_CATALOG_KINDS, googleToolkitOpen } from './composio-google-toolkits'

import type { TeamCatalogKind } from './composio-google-toolkits'
import type { ObjectId } from 'mongodb'

/** Filters `migratedFrom.kind` to rows moved from a personal credential, never a team binding. */
export const PERSONAL_MOVE = { $nin: TEAM_CATALOG_KINDS }

type LiveFields = {
  migratedFrom?: { kind: 'personal' | TeamCatalogKind; id: ObjectId }
  composioAccountId: string
  teamId: string
}

/**
 * A moved row runs only while its older record still names the same account: once that
 * record is gone, the copy is out of use at once, whatever cleanup is still to come.
 */
export async function liveCatalogRows<T extends LiveFields>(
  all: T[],
  member?: string,
): Promise<T[]> {
  const rows = await liveBindingRows(all, member)
  const moved = rows.filter((row) => row.migratedFrom && !isMovedBinding(row))

  if (!moved.length) return rows
  const sources = await personalCredentials()
    .find(
      { _id: { $in: moved.map((row) => row.migratedFrom!.id) } },
      { projection: { composioAccountId: 1 } },
    )
    .toArray()
  const live = new Set(sources.map((doc) => `${doc._id.toHexString()}:${doc.composioAccountId}`))

  return rows.filter(
    (row) =>
      !row.migratedFrom ||
      isMovedBinding(row) ||
      live.has(`${row.migratedFrom.id.toHexString()}:${row.composioAccountId}`),
  )
}

/** The row, or null once it is a moved row whose older record is gone or no longer lets the member. */
export const liveCatalogRow = async <T extends LiveFields>(row: T | null, member?: string) =>
  row && (await liveCatalogRows([row], member)).length === 1 ? row : null

/** The rows a member sees and names: a moved row hides with its switch and with its older record. */
export const inUseCatalogRows = <T extends LiveFields & { toolkit: string }>(rows: T[]) =>
  liveCatalogRows(rows.filter((row) => googleToolkitOpen(row.toolkit)))
