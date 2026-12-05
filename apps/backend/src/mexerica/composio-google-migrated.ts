import { ObjectId } from 'mongodb'

import { logEvent } from '@/lib/observability'
import { personalCredentials } from '@/models'

import { catalogConnectionKey } from './composio-action-parts'
import { withMemberRow } from './composio-connection-slots'
import { composioConnections } from './composio-connections'
import { revocations } from './composio-revocation-queue'
import { closeConnectionPolicy } from './connection-policy-store'

import type { ComposioConnection } from './composio-connections'
import type { ConnectionPolicyStore } from './connection-policy-store'

/** The catalog row moved from an older personal record, if any. */
export const migratedFromPersonal = (id: ObjectId) =>
  composioConnections().findOne({ 'migratedFrom.id': id })

/**
 * A moved row runs only while its older record still names the same account: once that
 * record is gone, the copy is out of use at once, whatever cleanup is still to come.
 */
type LiveFields = Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'>

export async function liveCatalogRows<T extends LiveFields>(rows: T[]): Promise<T[]> {
  const moved = rows.filter((row) => row.migratedFrom)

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
      live.has(`${row.migratedFrom.id.toHexString()}:${row.composioAccountId}`),
  )
}

/** The row, or null once it is a moved row whose older record is gone. */
export const liveCatalogRow = async <T extends LiveFields>(row: T | null) =>
  row && (await liveCatalogRows([row])).length === 1 ? row : null

/**
 * The hook the older disconnect calls once its record is deleted: under the member's lock,
 * so a move in flight cannot write the row back, the catalog row goes and its account is
 * queued for a durable revocation that retries until the provider confirms. It never throws:
 * the older record is already gone, and a row left behind no longer runs (liveCatalogRows).
 */
export async function forgetMigratedConnection(credential: {
  _id: ObjectId
  userId: string
  composioAccountId?: string
}) {
  if (!credential.composioAccountId) return
  try {
    await withMemberRow(credential.userId, async (session) => {
      const row = await composioConnections().findOne(
        { 'migratedFrom.id': credential._id, composioAccountId: credential.composioAccountId },
        { session },
      )

      if (!row) return
      const now = new Date()

      await revocations().updateOne(
        { _id: row.composioAccountId },
        {
          $setOnInsert: {
            teamId: row.teamId,
            userId: row.userId,
            via: 'migrated_disconnect',
            attempts: 0,
            nextAttemptAt: now,
            createdAt: now,
          },
        },
        { upsert: true, session },
      )
      await composioConnections().deleteOne({ _id: row._id }, { session })
    })
  } catch (error) {
    logEvent('warn', 'composio_google_migration.forget_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    })
  }
}

const PERSONAL_KEY = /^personal:([0-9a-f]{24})$/u
const CATALOG_KEY = /^composio:([0-9a-f]{24})$/u

/**
 * The other key of the same account, when it was moved: the older record for a catalog row,
 * the catalog row for an older record.
 */
async function twinKey(connection: string) {
  const personal = PERSONAL_KEY.exec(connection)?.[1]

  if (personal) {
    const row = await migratedFromPersonal(ObjectId.createFromHexString(personal))

    return row && { key: catalogConnectionKey(row._id), older: false }
  }
  const catalog = CATALOG_KEY.exec(connection)?.[1]
  const row =
    catalog &&
    (await composioConnections().findOne(
      { _id: ObjectId.createFromHexString(catalog), 'migratedFrom.id': { $exists: true } },
      { projection: { migratedFrom: 1 } },
    ))

  return row ? { key: `personal:${row.migratedFrom!.id.toHexString()}`, older: true } : null
}

/**
 * Closing a bot's choice for a moved account closes it on both paths, the twin first: a
 * failure leaves both as they were, and only a later failure of the save itself can leave
 * the twin closed, which narrows. Opening never crosses: each path is opened on its own.
 * The older key gets an explicit closed choice, which applies over its older rules.
 */
export async function closeMigratedChoice(
  pair: { teamId: string; botId: string; connection: string },
  actor: string,
) {
  const twin = await twinKey(pair.connection)

  if (!twin) return
  await closeConnectionPolicy({ ...pair, connection: twin.key }, actor, { create: twin.older })
}

/** A store whose closed choice of a moved account also closes the same account's other key. */
export const closingMigratedStore = (inner: ConnectionPolicyStore): ConnectionPolicyStore => ({
  read: (pair) => inner.read(pair),
  async save(pair, policy, expectedRevision, actor) {
    if (policy.mode === 'none') await closeMigratedChoice(pair, actor)

    return inner.save(pair, policy, expectedRevision, actor)
  },
})
