import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import {
  MAX_CONNECTIONS_PER_MEMBER,
  MAX_CONNECTIONS_PER_TEAM,
  MAX_PENDING_PER_MEMBER,
  composioConnections,
  pendingConnections,
} from './composio-connections'
import { inMembership, normalizeId, pairMembership, teamMembers } from './composio-departure-marks'
import { countedCatalogRows } from './composio-google-toolkits'
import { canonicalIds } from './composio-id-case'
import { leavingAmong } from './composio-team-connections'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { ClientSession } from 'mongodb'

const members = () =>
  db().collection<{ _id: string; revision: number; removedAt?: Date }>('mexerica_composio_members')

const removed = () => new AppError(404, 'composio_connection_not_found', 'No connection is waiting')
const deleting = () => new AppError(403, 'forbidden', 'This account is being deleted')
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

/**
 * Holds these members' rows, in one order, in the caller's transaction: a removal marked
 * meanwhile waits for it, or makes it start over and see the mark.
 */
export async function holdMemberRows(userIds: string[], session: ClientSession) {
  const ids = [...new Set(userIds.map(normalizeId))].sort((a, b) => a.localeCompare(b))

  if (!ids.length) return
  await members().bulkWrite(
    ids.map((id) => ({
      updateOne: { filter: { _id: id }, update: { $inc: { revision: 1 } }, upsert: true },
    })),
    { session },
  )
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

/**
 * Whether the team's own cap is reached. A row stopped when its administrator left does not
 * count: it can only be removed, and an administrator removes it on the team list.
 */
export async function teamAtLimit(teamId: string, session: ClientSession) {
  return (
    (await composioConnections().countDocuments(
      { teamId: normalizeId(teamId), space: 'team', orphanedAt: { $exists: false } },
      { session },
    )) >= MAX_CONNECTIONS_PER_TEAM
  )
}

/** Whether the member already has all the connections of their own that one may have. */
export async function memberAtLimit(teamId: string, userId: string, session: ClientSession) {
  return (
    (await composioConnections().countDocuments(
      { teamId: normalizeId(teamId), userId: normalizeId(userId), ...countedCatalogRows() },
      { session },
    )) >= MAX_CONNECTIONS_PER_MEMBER
  )
}

/** Whether one more connection fits: a team's own cap for a team attempt, else the member's. */
const atLimit = (slot: PendingConnection, session: ClientSession) =>
  slot.space === 'team'
    ? teamAtLimit(slot.teamId, session)
    : memberAtLimit(slot.teamId, slot.userId, session)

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

/** The owner's lock and then the team's, the order a team attempt takes them in. */
export async function withOwnerAndTeam(
  userId: string,
  teamId: string,
  body: (session: ClientSession) => Promise<void>,
) {
  await ensureTeamRow({ space: 'team', teamId })
  await withMemberLock(userId, async (session) => {
    await holdTeamRow(teamId, session)
    await body(session)
  })
}

/**
 * Inside the caller's transaction, holding their own row: whether they administer the team now
 * and their account is not on its way out. The role read at the door is older than the wait for
 * the locks, and someone demoted meanwhile decides nothing.
 */
export async function administratorNow(teamId: string, userId: string, session: ClientSession) {
  await holdMemberRows([userId], session)
  const user = normalizeId(userId)
  const doc = await teamMembers(teamId, session)
  const mine = doc?.deletedAt
    ? undefined
    : doc?.members.find((member) => member.userId.toHexString() === user && !member.deletedAt)

  return mine?.role === 'ADMINISTRATOR' && !(await leavingAmong([user], session)).size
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
    // A deletion asked for, even one whose first pass stopped before the mark, stops it here.
    if ((await leavingAmong([userId], session)).size) throw deleting()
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
          // Team attempts have their own allowance, so they never use up a personal one.
          space: slot.space === 'team' ? 'team' : { $exists: false },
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
 * Returns why it was refused; the attempt is then left for the caller to retire. `write`, when
 * given, writes the connection instead of a plain insert.
 */
export async function adoptSlot(
  pending: PendingConnection,
  connection: ComposioConnection,
  write?: (session: ClientSession) => Promise<AppError | undefined>,
) {
  let refused: AppError | undefined

  await ensureTeamRow(pending)
  await withMemberLock(pending.userId, async (session) => {
    refused = undefined
    if (pending.space === 'team') await holdTeamRow(pending.teamId, session)
    if ((await leavingAmong([pending.userId], session)).size) {
      refused = deleting()

      return
    }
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
    if (await atLimit(pending, session)) {
      refused = new AppError(409, 'composio_connection_limit', 'Too many catalog connections')

      return
    }
    refused = write ? await write(session) : undefined
    if (refused) return
    if (!write) await composioConnections().insertOne(connection, { session })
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
