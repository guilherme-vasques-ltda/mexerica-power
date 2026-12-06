import { personalCredentials } from '@/models/personal-credentials'

import { catalogConnectionKey } from './connection-policy'
import { closeConnectionPolicies } from './connection-policy-store'

import type { ComposioConnection } from './composio-connection-types'
import type { ClientSession } from 'mongodb'

export type RemovedRow = Pick<ComposioConnection, '_id' | 'migratedFrom'>

/**
 * Closes every bot's choice for removed catalog rows, so no choice is left naming a connection
 * that no longer exists. A moved Google row's older record is closed too, but only once that
 * record is gone: one reconnected in place keeps its id with another account, and its choices.
 */
export async function closeRemovedCatalogPolicies(
  rows: RemovedRow[],
  actor: string,
  session?: ClientSession,
) {
  if (!rows.length) return
  const keys = rows.map((row) => catalogConnectionKey(row._id))

  for (const { migratedFrom } of rows) {
    if (migratedFrom?.kind !== 'personal') continue
    if (await personalCredentials().countDocuments({ _id: migratedFrom.id }, { session })) continue
    keys.push(`personal:${migratedFrom.id.toHexString()}`)
  }
  await closeConnectionPolicies(keys, actor, session)
}
