import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { personalCredentials } from '@/models/personal-credentials'

import { withMemberRow } from './composio-connection-slots'
import { PERSONAL_ROWS, composioConnections } from './composio-connections'
import { currentMembership, normalizeId } from './composio-departure-marks'
import { liveStatusOf } from './composio-generic-keys'
import { liveCatalogRow } from './composio-google-live'
import { TEAM_CATALOG_KINDS } from './composio-google-toolkits'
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

/**
 * The last read before a catalog call, right after the membership's: the row still names the
 * same account in the same state and, when moved, its older record still names it too. The
 * older disconnect deletes that record in one write, so a call either reads it gone and is
 * refused, or read it before; what is left is the time from this read to the request, as for
 * a departure (MEP-187). The member's lock would not narrow it: that delete does not take it.
 */
export async function assertCurrentConnection(connection: ComposioConnection, member?: string) {
  const team = connection.space === 'team'
  const current = await composioConnections().countDocuments({
    _id: connection._id,
    teamId: connection.teamId,
    userId: connection.userId,
    // A team connection runs only while it still lists the bot's owner and is not stopped.
    ...(team
      ? {
          space: 'team',
          memberAllowList: normalizeId(member ?? ''),
          orphanedAt: { $exists: false },
        }
      : PERSONAL_ROWS),
    composioAccountId: connection.composioAccountId,
    status: liveStatusOf(connection),
    ...(connection.projectBinding
      ? { 'projectBinding.revision': connection.projectBinding.revision }
      : {}),
  })

  if (!current || !(await liveCatalogRow(connection, team ? member : undefined))) {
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

/**
 * In a departure's transaction: the older records of the moved rows that go, when they still
 * name the same account, so the older route cannot run the account the queue is revoking.
 */
export async function retireOrigins(
  rows: Pick<ComposioConnection, 'migratedFrom' | 'composioAccountId'>[],
  session: ClientSession,
) {
  for (const { migratedFrom, composioAccountId } of rows) {
    if (!migratedFrom) continue
    await personalCredentials().deleteOne({ _id: migratedFrom.id, composioAccountId }, { session })
  }
}

/**
 * The older route's last read before its call, with or without a switch: the record still
 * names the account, so a disconnect or a departure made meanwhile stops it. A record with a
 * moved row also runs only in the team entry it was moved in, so a departure the sweep has
 * not cleared yet stops it even after the person joins again.
 */
export async function assertOlderRecordCurrent(credential: {
  _id: ObjectId
  composioAccountId?: string
}) {
  const { _id, composioAccountId } = credential
  const copy = await composioConnections().findOne(
    { 'migratedFrom.id': _id },
    { projection: { teamId: 1, userId: 1, membership: 1 } },
  )

  if (
    (copy && !(await currentMembership(copy.teamId, copy.userId ?? ''))(copy)) ||
    !(await personalCredentials().countDocuments({ _id, composioAccountId }))
  ) {
    throw new AppError(404, 'personal_credential_not_connected', 'This account was disconnected')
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
      {
        $match: {
          'migratedFrom.id': { $exists: true },
          'migratedFrom.kind': { $nin: TEAM_CATALOG_KINDS },
        },
      },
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
    if (!orphan.userId) continue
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

/** The member a bot's key belongs to: the older record's or the catalog row's, if either exists. */
async function keyOwner(connection: string) {
  const personal = PERSONAL_KEY.exec(connection)?.[1]
  const catalog = CATALOG_KEY.exec(connection)?.[1]
  const owner = personal
    ? await personalCredentials().findOne(
        { _id: ObjectId.createFromHexString(personal) },
        { projection: { userId: 1 } },
      )
    : catalog &&
      (await composioConnections().findOne(
        { _id: ObjectId.createFromHexString(catalog) },
        { projection: { userId: 1 } },
      ))

  return owner ? owner.userId : null
}

/**
 * The other key of the same account, when it was moved: the older record for a catalog row,
 * the catalog row for an older record. Read under the member's lock, so a move that commits
 * meanwhile is either seen here or comes after, its row closed for every bot.
 */
async function twinKey(connection: string, session: ClientSession) {
  const personal = PERSONAL_KEY.exec(connection)?.[1]

  if (personal) {
    const row = await composioConnections().findOne(
      {
        'migratedFrom.id': ObjectId.createFromHexString(personal),
        'migratedFrom.kind': { $nin: TEAM_CATALOG_KINDS },
      },
      { projection: { _id: 1 }, session },
    )

    return row && { key: `composio:${row._id.toHexString()}`, older: false }
  }
  const catalog = CATALOG_KEY.exec(connection)?.[1]
  const row =
    catalog &&
    (await composioConnections().findOne(
      {
        _id: ObjectId.createFromHexString(catalog),
        'migratedFrom.id': { $exists: true },
        'migratedFrom.kind': { $nin: TEAM_CATALOG_KINDS },
      },
      { projection: { migratedFrom: 1 }, session },
    ))

  return row ? { key: `personal:${row.migratedFrom!.id.toHexString()}`, older: true } : null
}

/**
 * The policy store of the bot screen. A closed choice of a member's key closes both keys of a
 * moved account in one transaction under the member's lock, the one the move takes, after
 * checking the revision: a stale save changes neither. The older key gets an explicit closed
 * choice, which applies over its older rules. Opening never crosses: each path opens alone.
 */
export const closingMigratedStore: ConnectionPolicyStore = {
  read: (pair) => mongoConnectionPolicyStore.read(pair),
  async save(pair, policy, expectedRevision, actor) {
    const owner = policy.mode === 'none' ? await keyOwner(pair.connection) : null

    if (!owner) return mongoConnectionPolicyStore.save(pair, policy, expectedRevision, actor)
    await ensureConnectionPolicyIndexes()
    let saved: Awaited<ReturnType<ConnectionPolicyStore['save']>> = null

    await withMemberRow(owner, async (session) => {
      const store = connectionPolicyStoreIn(session)

      saved = null
      if (((await store.read(pair))?.revision ?? 0) !== expectedRevision) return
      const twin = await twinKey(pair.connection, session)

      saved = await store.save(pair, policy, expectedRevision, actor)
      if (!saved || !twin) return
      await closeConnectionPolicy({ ...pair, connection: twin.key }, actor, session, {
        create: twin.older,
      })
    })

    return saved
  },
}
