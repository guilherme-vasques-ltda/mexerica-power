import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { personalCredentials } from '@/models/personal-credentials'

import { withMemberRow } from './composio-connection-slots'
import { composioConnections } from './composio-connections'
import { liveStatusOf } from './composio-generic-keys'
import { liveCatalogRow } from './composio-google-live'
import { revocations } from './composio-revocation-queue'
import {
  closeConnectionPolicy,
  connectionPolicyStoreIn,
  ensureConnectionPolicyIndexes,
  mongoConnectionPolicyStore,
} from './connection-policy-store'

import type { ComposioConnection } from './composio-connections'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { ClientSession } from 'mongodb'

/** The catalog row moved from an older personal record, if any. */
export const migratedFromPersonal = (id: ObjectId) =>
  composioConnections().findOne({ 'migratedFrom.id': id })

/**
 * The last read before a catalog call, right after the membership's: the row still names the
 * same account in the same state and, when moved, its older record still names it too. The
 * older disconnect deletes that record in one write, so a call either reads it gone and is
 * refused, or read it before; what is left is the time from this read to the request, as for
 * a departure (MEP-187). The member's lock would not narrow it: that delete does not take it.
 */
export async function assertCurrentConnection(connection: ComposioConnection) {
  const current = await composioConnections().countDocuments({
    _id: connection._id,
    teamId: connection.teamId,
    userId: connection.userId,
    composioAccountId: connection.composioAccountId,
    status: liveStatusOf(connection),
    ...(connection.projectBinding
      ? { 'projectBinding.revision': connection.projectBinding.revision }
      : {}),
  })

  if (!current || !(await liveCatalogRow(connection))) {
    throw new AppError(
      409,
      'composio_reconnect_required',
      'This connection must be reconnected by its owner',
    )
  }
}

/** In the caller's transaction: the row goes and, when asked, its account joins the durable queue. */
async function retireCopy(session: ClientSession, row: ComposioConnection, revoke: boolean) {
  const now = new Date()

  if (revoke) {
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
  }
  await composioConnections().deleteOne({ _id: row._id }, { session })
}

/**
 * The hook the older disconnect calls once its record is deleted: under the member's lock,
 * so a move in flight cannot write the row back, the catalog row goes and its account is
 * queued in the same transaction, for a revocation that retries until the provider confirms.
 * It never throws: the older record is already gone, a row left behind no longer runs, and
 * the departure sweep queues it (queueOrphanedCopies).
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

      if (row) await retireCopy(session, row, true)
    })
  } catch (error) {
    logEvent('warn', 'composio_google_migration.forget_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    })
  }
}

const ORPHAN_BATCH = 100

/**
 * The departure sweep's safety net for a disconnect whose hook never finished (a crash, a
 * failed transaction): a moved row whose older record no longer names its account goes, and
 * its account is queued unless another record still holds it. Each under its member's lock.
 */
export async function queueOrphanedCopies(limit = ORPHAN_BATCH) {
  const orphans = await composioConnections()
    .aggregate<ComposioConnection>([
      { $match: { 'migratedFrom.id': { $exists: true } } },
      {
        $lookup: {
          from: personalCredentials().collectionName,
          let: { id: '$migratedFrom.id', account: '$composioAccountId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$_id', '$$id'] }, { $eq: ['$composioAccountId', '$$account'] }],
                },
              },
            },
            { $project: { _id: 1 } },
          ],
          as: 'origin',
        },
      },
      { $match: { origin: { $size: 0 } } },
      { $limit: limit },
      { $project: { origin: 0 } },
    ])
    .toArray()

  for (const orphan of orphans) {
    await withMemberRow(orphan.userId, async (session) => {
      const { composioAccountId } = orphan
      const row = await composioConnections().findOne(
        { _id: orphan._id, composioAccountId },
        { session },
      )

      if (!row) return
      const origin = { _id: orphan.migratedFrom!.id, composioAccountId }

      if (await personalCredentials().countDocuments(origin, { session })) return
      const heldByRecord = await personalCredentials().countDocuments(
        { composioAccountId },
        { session },
      )
      const heldByRow = await composioConnections().countDocuments(
        { composioAccountId, _id: { $ne: row._id } },
        { session },
      )

      await retireCopy(session, row, !heldByRecord && !heldByRow)
    })
  }

  return orphans.length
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

    return row && { key: `composio:${row._id.toHexString()}`, older: false }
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
 * The policy store of the bot screen. A closed choice of a moved account closes both of its
 * keys in one transaction, after checking the revision: a stale save changes neither. The
 * older key gets an explicit closed choice, which applies over its older rules. Opening never
 * crosses: each path is opened on its own.
 */
export const closingMigratedStore: ConnectionPolicyStore = {
  read: (pair) => mongoConnectionPolicyStore.read(pair),
  async save(pair, policy, expectedRevision, actor) {
    const twin = policy.mode === 'none' ? await twinKey(pair.connection) : null

    if (!twin) return mongoConnectionPolicyStore.save(pair, policy, expectedRevision, actor)
    await ensureConnectionPolicyIndexes()
    let saved: Awaited<ReturnType<ConnectionPolicyStore['save']>> = null

    await withTransaction(async (session) => {
      const store = connectionPolicyStoreIn(session)

      saved = null
      if (((await store.read(pair))?.revision ?? 0) !== expectedRevision) return
      saved = await store.save(pair, policy, expectedRevision, actor)
      if (!saved) return
      await closeConnectionPolicy({ ...pair, connection: twin.key }, actor, session, {
        create: twin.older,
      })
    })

    return saved
  },
}
