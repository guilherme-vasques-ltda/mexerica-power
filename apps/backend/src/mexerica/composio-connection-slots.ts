import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  MAX_CONNECTIONS_PER_MEMBER,
  MAX_PENDING_PER_MEMBER,
  composioConnections,
  pendingConnections,
} from './composio-connections'
import { normalizeId, pairDeparted } from './composio-departure-marks'
import { canonicalIds } from './composio-id-case'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { ClientSession } from 'mongodb'

const members = () =>
  db().collection<{ _id: string; revision: number; removedAt?: Date }>('mexerica_composio_members')

const removed = () => new AppError(404, 'composio_connection_not_found', 'No connection is waiting')
const departed = () =>
  new AppError(403, 'composio_team_membership_ended', 'You are no longer a member of this team')

/** Holds the user's row for the transaction, the lock every catalog connection write takes. */
export async function withMemberRow(
  userId: string,
  body: (session: ClientSession, row: { removedAt?: Date } | null) => Promise<void>,
) {
  const id = normalizeId(userId)

  await canonicalIds()
  await members().updateOne({ _id: id }, { $setOnInsert: { revision: 0 } }, { upsert: true })
  await withTransaction(async (session) => {
    const row = await members().findOneAndUpdate(
      { _id: id },
      { $inc: { revision: 1 } },
      { session, returnDocument: 'after' },
    )

    await body(session, row)
  })
}

/**
 * Runs body in a transaction that holds the user's row, so the counts it reads and the
 * rows it writes cannot interleave with another request's or with the user's removal.
 * A removed user gets nothing new.
 */
export async function withMemberLock(
  userId: string,
  body: (session: ClientSession) => Promise<void>,
) {
  await withMemberRow(userId, async (session, row) => {
    if (row?.removedAt) throw removed()
    await body(session)
  })
}

/** Recorded before the user's connections are removed; no slot is taken or adopted after. */
export async function markMemberRemoved(userId: string) {
  await members().updateOne(
    { _id: normalizeId(userId) },
    { $set: { removedAt: new Date() }, $setOnInsert: { revision: 0 } },
    { upsert: true },
  )
}

/** Takes an attempt slot, counted under the member's lock, before Composio creates anything. */
export function reserveSlot(slot: PendingConnection) {
  const { teamId, userId } = slot

  return withMemberLock(userId, async (session) => {
    if (await pairDeparted(teamId, userId, session)) throw departed()
    if (
      !slot.reconnectOf &&
      (await composioConnections().countDocuments({ teamId, userId }, { session })) >=
        MAX_CONNECTIONS_PER_MEMBER
    ) {
      throw new AppError(409, 'composio_connection_limit', 'Too many catalog connections')
    }
    if (
      (await pendingConnections().countDocuments(
        {
          teamId,
          userId,
          cancelled: { $ne: true },
          $or: [
            { expiresAt: { $gt: new Date() } },
            { personalKey: true, composioAccountId: '' },
            { projectCandidate: true, composioAccountId: '' },
          ],
        },
        { session },
      )) >= MAX_PENDING_PER_MEMBER
    ) {
      throw new AppError(
        429,
        'composio_connection_pending_limit',
        'Too many connections in progress',
      )
    }
    await pendingConnections().insertOne(slot, { session })
  })
}

/**
 * Turns a claimed attempt into the connection in one transaction under the member's
 * lock: the limit holds for parallel completions and a crash leaves one or the other.
 * Returns why it was refused; the attempt is then left for the caller to retire.
 */
export async function adoptSlot(pending: PendingConnection, connection: ComposioConnection) {
  let refused: AppError | undefined

  await withMemberLock(pending.userId, async (session) => {
    refused = undefined
    const claimed = await pendingConnections().findOne(
      {
        _id: pending._id,
        processing: true,
        cancelled: { $ne: true },
        revokingAt: { $exists: false },
      },
      { session },
    )

    if (!claimed) {
      refused = new AppError(404, 'composio_connection_not_ready', 'No connection is waiting')

      return
    }
    if (await pairDeparted(pending.teamId, pending.userId, session)) {
      refused = departed()

      return
    }
    if (
      (await composioConnections().countDocuments(
        { teamId: pending.teamId, userId: pending.userId },
        { session },
      )) >= MAX_CONNECTIONS_PER_MEMBER
    ) {
      refused = new AppError(409, 'composio_connection_limit', 'Too many catalog connections')

      return
    }
    await composioConnections().insertOne(connection, { session })
    await pendingConnections().deleteOne({ _id: pending._id }, { session })
  })

  return refused
}

/** Gives a claimed attempt back so its member can finish it again. */
export function releaseSlot(pending: PendingConnection) {
  return pendingConnections().updateOne(
    { _id: pending._id, processing: true },
    { $unset: { processing: '' } },
  )
}
