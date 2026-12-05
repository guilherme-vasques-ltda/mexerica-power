import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  MAX_CONNECTIONS_PER_MEMBER,
  MAX_CONNECTIONS_PER_TEAM,
  MAX_PENDING_PER_MEMBER,
  composioConnections,
  pendingConnections,
} from './composio-connections'
import { inMembership, normalizeId, pairMembership } from './composio-departure-marks'
import { countedCatalogRows } from './composio-google-toolkits'
import { canonicalIds } from './composio-id-case'
import { queueRevocation } from './composio-revocation-queue'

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

const teamRowId = (teamId: string) => `team:${normalizeId(teamId)}`

/** The team's own row, next to its members': every team connection write holds it. */
export async function holdTeamRow(teamId: string, session: ClientSession) {
  await members().updateOne({ _id: teamRowId(teamId) }, { $inc: { revision: 1 } }, { session })
}

/** A transaction that holds the team's row, so its connections' count and lists do not interleave. */
export async function withTeamRow(teamId: string, body: (session: ClientSession) => Promise<void>) {
  await members().updateOne(
    { _id: teamRowId(teamId) },
    { $setOnInsert: { revision: 0 } },
    { upsert: true },
  )
  await withTransaction(async (session) => {
    await holdTeamRow(teamId, session)
    await body(session)
  })
}

const ensureTeamRow = (slot: { space?: 'team'; teamId: string }) =>
  slot.space === 'team'
    ? members().updateOne(
        { _id: teamRowId(slot.teamId) },
        { $setOnInsert: { revision: 0 } },
        { upsert: true },
      )
    : undefined

/** Whether one more connection fits: a team's own cap for a team attempt, else the member's. */
async function atLimit(slot: PendingConnection, session: ClientSession) {
  const { teamId, userId } = slot

  return slot.space === 'team'
    ? (await composioConnections().countDocuments({ teamId, space: 'team' }, { session })) >=
        MAX_CONNECTIONS_PER_TEAM
    : (await composioConnections().countDocuments(
        { teamId, userId, ...countedCatalogRows() },
        { session },
      )) >= MAX_CONNECTIONS_PER_MEMBER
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

/** The membership a write belongs to, read under the lock; a membership that is over refuses. */
async function membershipFor(teamId: string, userId: string, session: ClientSession) {
  const membership = await pairMembership(teamId, userId, session)

  if (membership.state === 'ended') throw departed()

  return membership.state === 'active' ? membership : undefined
}

/** Takes an attempt slot, counted under the member's lock, before Composio creates anything. */
export async function reserveSlot(slot: PendingConnection) {
  const { teamId, userId } = slot

  await ensureTeamRow(slot)

  return withMemberLock(userId, async (session) => {
    if (slot.space === 'team') await holdTeamRow(teamId, session)
    const current = await membershipFor(teamId, userId, session)

    if (current) slot.membership = current.generation
    if (!slot.reconnectOf && (await atLimit(slot, session))) {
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
export async function adoptSlot(
  pending: PendingConnection,
  connection: ComposioConnection,
  replaces: ComposioConnection | null = null,
) {
  let refused: AppError | undefined

  await ensureTeamRow(pending)
  await withMemberLock(pending.userId, async (session) => {
    refused = undefined
    if (pending.space === 'team') await holdTeamRow(pending.teamId, session)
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
    const current = await membershipFor(pending.teamId, pending.userId, session).catch(
      (error: unknown) => {
        refused = error as AppError
      },
    )

    if (refused) return
    // An attempt of another entry, or of an unknown one once there were several, never adopts.
    if (current && !inMembership(claimed, current)) {
      refused = departed()

      return
    }
    const membership = current?.generation ?? claimed.membership

    if (membership !== undefined) connection.membership = membership
    if (replaces) {
      refused = await replaceTeamRow(replaces, connection, session)
      if (!refused) await pendingConnections().deleteOne({ _id: pending._id }, { session })

      return
    }
    if (await atLimit(pending, session)) {
      refused = new AppError(409, 'composio_connection_limit', 'Too many catalog connections')

      return
    }
    await composioConnections().insertOne(connection, { session })
    await pendingConnections().deleteOne({ _id: pending._id }, { session })
  })

  return refused
}

/**
 * A team connection reconnected with the same account in place: its id, name, number, list
 * and releases stay, it is no longer waiting, and the account it held is queued to go.
 */
async function replaceTeamRow(
  previous: ComposioConnection,
  connection: ComposioConnection,
  session: ClientSession,
) {
  const next = {
    userId: connection.userId,
    composioUserId: connection.composioUserId,
    composioAccountId: connection.composioAccountId,
    authConfigId: connection.authConfigId,
    identity: connection.identity,
    status: connection.status,
    ...(connection.membership === undefined ? {} : { membership: connection.membership }),
    updatedAt: connection.updatedAt,
  }
  const replaced = await composioConnections().findOneAndUpdate(
    {
      _id: previous._id,
      teamId: previous.teamId,
      space: 'team',
      toolkit: connection.toolkit,
      composioAccountId: previous.composioAccountId,
      identity: previous.identity,
    },
    {
      $set: next,
      $unset: {
        orphanedAt: '',
        ...(connection.membership === undefined ? { membership: '' } : {}),
      },
    },
    { session, returnDocument: 'after' },
  )

  if (!replaced) return new AppError(404, 'composio_connection_not_found', 'Connection not found')
  if (previous.composioAccountId !== connection.composioAccountId) {
    await queueRevocation(previous.composioAccountId, previous, 'team_replaced', session)
  }
  Object.assign(connection, replaced)

  return undefined
}

/** Gives a claimed attempt back so its member can finish it again. */
export function releaseSlot(pending: PendingConnection) {
  return pendingConnections().updateOne(
    { _id: pending._id, processing: true },
    { $unset: { processing: '' } },
  )
}
