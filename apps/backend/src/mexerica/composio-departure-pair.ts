import { db } from '@/lib/db'

import { withMemberRow } from './composio-connection-slots'
import {
  PERSONAL_ROWS,
  composioConnections,
  pendingConnections,
  ready,
} from './composio-connections'
import {
  ANY_CASE,
  authorized,
  endedRows,
  markDeparted,
  membershipIn,
  normalizeId,
  teamMembers,
  unboundRows,
} from './composio-departure-marks'
import { notHeldByBinding } from './composio-figma-live'
import { retireOrigins } from './composio-google-migrated'
import { revocations } from './composio-revocation-queue'
import { closeRemovedCatalogPolicies } from './team-data/personal-sign-in-closure'
import type { DepartureVia, Membership } from './composio-departure-marks'

let indexes: Promise<unknown> | undefined

/** The queue exists before any transaction writes to it, and earlier rows are stored in one case. */
export function departureIndexes() {
  indexes ??= Promise.all([
    ready(),
    revocations().createIndex({ failedAt: 1, nextAttemptAt: 1 }),
    db().collection('mexerica_composio_departures').createIndex({ departedAt: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

export type Departed = { accounts: string[]; attempts: string[] }

/**
 * Ends what a member's finished membership of one team created. Under the member's lock,
 * in one transaction: an ongoing departure is marked, every connected account of that
 * membership is queued for revocation and its connection deleted, and its attempts are
 * stopped. A write that already holds the lock finishes first and is removed here; one
 * that comes later reads the team's record (or, for a team this server does not know,
 * the mark) and is refused. A member who has joined again keeps what the new membership
 * created. A stopped attempt can no longer become a connection; it stays as its own
 * revocation record until Composio confirms, as it always has. A team connection the member
 * authorized is not deleted: its account is queued the same way and the row waits, stopped,
 * with its name, list and releases, for an administrator to remove it (MEP-96).
 * Only a deleted team takes it with the rest.
 */

export async function departPair(
  teamId: string,
  userId: string,
  via: DepartureVia,
): Promise<Departed> {
  await departureIndexes()
  const team = normalizeId(teamId)
  const user = normalizeId(userId)
  const departed: Departed = { accounts: [], attempts: [] }

  await withMemberRow(user, async (session) => {
    // A deleted team ends every membership in it, whatever its record still shows.
    const membership: Membership =
      via === 'team_deleted'
        ? { state: 'ended' }
        : membershipIn(await teamMembers(team, session), user)
    const rows = endedRows(team, user, membership)
    const gone =
      via === 'team_deleted'
        ? { $or: [rows.connections, authorized(rows.connections)] }
        : { ...rows.connections, ...PERSONAL_ROWS }
    const stop =
      via === 'team_deleted'
        ? null
        : {
            ...authorized(rows.connections),
            space: 'team' as const,
            orphanedAt: { $exists: false },
          }

    if (membership.state !== 'active') await markDeparted(team, user, via, session)
    const connections = await composioConnections()
      .find(gone, {
        session,
        collation: ANY_CASE,
        projection: { composioAccountId: 1, migratedFrom: 1 },
      })
      .toArray()
    const stopped = stop
      ? await composioConnections()
          .find(stop, {
            session,
            collation: ANY_CASE,
            projection: { composioAccountId: 1, migratedFrom: 1 },
          })
          .toArray()
      : []

    departed.accounts = [
      ...new Set(
        [...connections, ...(await notHeldByBinding(team, stopped, session))]
          .map((row) => row.composioAccountId)
          .filter(Boolean),
      ),
    ]
    departed.attempts = (
      await pendingConnections()
        .find(rows.pending, { session, collation: ANY_CASE, projection: { _id: 1 } })
        .toArray()
    ).map((row) => row._id)
    const now = new Date()

    for (const accountId of departed.accounts) {
      await revocations().updateOne(
        { _id: accountId },
        {
          $setOnInsert: {
            teamId: team,
            userId: user,
            via,
            attempts: 0,
            nextAttemptAt: now,
            createdAt: now,
          },
        },
        { upsert: true, session },
      )
    }
    await retireOrigins(connections, session)
    await composioConnections().deleteMany(gone, { session, collation: ANY_CASE })
    await closeRemovedCatalogPolicies(connections, user, session)
    if (stopped.length) {
      await composioConnections().updateMany(
        { _id: { $in: stopped.map((row) => row._id) } },
        { $set: { status: 'needs_reconnect', orphanedAt: now, updatedAt: now } },
        { session },
      )
    }
    if (departed.attempts.length) {
      await pendingConnections().updateMany(
        { _id: { $in: departed.attempts } },
        { $set: { cancelled: true, expiresAt: new Date(0) } },
        { session },
      )
    }
    const unbound = unboundRows(team, user, membership)

    if (unbound && membership.state === 'active') {
      const bind = { $set: { membership: membership.generation } }
      const options = { session, collation: ANY_CASE }

      await composioConnections().updateMany(unbound, bind, options)
      await pendingConnections().updateMany(unbound, bind, options)
    }
  })

  return departed
}

/** Every member the team had and everyone with a catalog row in it, each removed as a departure. */
