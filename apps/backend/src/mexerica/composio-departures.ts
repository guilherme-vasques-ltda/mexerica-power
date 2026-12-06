import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'

import { composioRevoker } from './composio-connection-revoke'
import { withMemberRow } from './composio-connection-slots'
import {
  composioConnections,
  deleteComposioAccountWith,
  EXPIRED_SWEEP_BATCH,
  PERSONAL_ROWS,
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
import { queueOrphanedCopies, retireOrigins } from './composio-google-migrated'
import { departureRevoker, revocations, sweepStep } from './composio-revocation-queue'
import { notErased } from './live-teams'

import type { Request } from './composio-connections'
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

type Departed = { accounts: string[]; attempts: string[] }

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
export async function departTeam(teamId: string) {
  await departureIndexes()
  const team = normalizeId(teamId)
  const doc = await teamMembers(team)
  const users = new Set(await notErased((doc?.members ?? []).map((m) => m.userId.toHexString())))

  for (const collection of [composioConnections(), pendingConnections()]) {
    for (const userId of await collection.distinct(
      'userId',
      { teamId: team },
      { collation: ANY_CASE },
    )) {
      if (typeof userId === 'string') users.add(normalizeId(userId))
    }
  }
  // A team connection has no owner: it goes with the administrator who authorized it.
  for (const userId of await composioConnections().distinct(
    'authorizedBy',
    { teamId: team },
    { collation: ANY_CASE },
  )) {
    if (typeof userId === 'string') users.add(normalizeId(userId))
  }
  const departed: Departed = { accounts: [], attempts: [] }

  for (const userId of users) {
    const one = await departPair(team, userId, 'team_deleted')

    departed.accounts.push(...one.accounts)
    departed.attempts.push(...one.attempts)
  }

  return departed
}

/**
 * Finds what a departure did not reach, such as one handled by an earlier build or a server
 * stopped between the membership change and its hook. It reads the record the same way as the hook,
 * so a member who already joined again still loses what the old membership created. A team
 * this server does not know is left alone.
 */
export async function reconcileDepartures(): Promise<number> {
  await departureIndexes()
  const pairs = new Map<string, { teamId: string; userId: string }>()
  const group = {
    $group: {
      _id: {
        teamId: { $toLower: '$teamId' },
        userId: { $toLower: { $ifNull: ['$authorizedBy', '$userId'] } },
      },
    },
  }
  const groups = [
    ...(await composioConnections()
      .aggregate<{ _id: { teamId: string; userId: string } }>([group])
      .toArray()),
    // A stopped attempt is already on its way out; only one that could still finish counts.
    ...(await pendingConnections()
      .aggregate<{ _id: { teamId: string; userId: string } }>([
        { $match: { cancelled: { $ne: true } } },
        group,
      ])
      .toArray()),
  ]

  for (const { _id } of groups) pairs.set(`${_id.teamId}:${_id.userId}`, _id)
  const docs = new Map<string, Awaited<ReturnType<typeof teamMembers>>>()
  let departed = 0

  for (const { teamId, userId } of pairs.values()) {
    if (!docs.has(teamId)) docs.set(teamId, await teamMembers(teamId))
    const doc = docs.get(teamId) ?? null

    if (!doc) continue
    const membership = membershipIn(doc, userId)
    const rows = endedRows(teamId, userId, membership)
    const unbound = unboundRows(teamId, userId, membership)
    const stale =
      (unbound
        ? (await composioConnections().countDocuments(unbound, { collation: ANY_CASE, limit: 1 })) +
          (await pendingConnections().countDocuments(unbound, { collation: ANY_CASE, limit: 1 }))
        : 0) +
      (await composioConnections().countDocuments(rows.connections, {
        collation: ANY_CASE,
        limit: 1,
      })) +
      // A stopped team connection already waits for its administrators.
      (await composioConnections().countDocuments(
        { ...authorized(rows.connections), orphanedAt: { $exists: false } },
        { collation: ANY_CASE, limit: 1 },
      )) +
      (await pendingConnections().countDocuments(
        { ...rows.pending, cancelled: { $ne: true } },
        { collation: ANY_CASE, limit: 1 },
      ))

    if (stale === 0) continue
    await departPair(teamId, userId, 'reconcile')
    departed++
  }
  if (departed > 0) logEvent('warn', 'composio.departure.reconciled', { pairs: departed })

  return departed
}

const composioReady = () => Boolean(config.byos.composio.apiKey?.trim())

/**
 * The hooks the team routes call after a membership ends. The membership change is already
 * done, so these never fail the request: what they could not finish, the sweep finishes.
 * The sweep works whether or not the catalog is on: the local part always, the requests to
 * Composio whenever its key is set.
 */
export function createComposioDepartures(
  deps: { request?: Request; available?: () => boolean } = {},
) {
  const request = deps.request ?? composioRequest
  const available = deps.available ?? composioReady
  const deleteAccount = (accountId: string) => deleteComposioAccountWith(request, accountId)
  const { processRevocations } = departureRevoker(deleteAccount)
  const { revokePending } = composioRevoker(deleteAccount, request)

  async function settle(via: DepartureVia, run: () => Promise<Departed>) {
    try {
      const { accounts, attempts } = await run()

      if (!available()) return
      if (accounts.length) await processRevocations(accounts, accounts.length)
      if (attempts.length) await revokePending({ _id: { $in: attempts } })
    } catch (error) {
      logEvent('warn', 'composio.departure.deferred', {
        via,
        errorName: error instanceof Error ? error.name : 'unknown',
      })
    }
  }

  return {
    memberLeft: (teamId: string, userId: string, via: 'team_leave' | 'team_removal') =>
      settle(via, () => departPair(teamId, userId, via)),
    teamDeleted: (teamId: string) => settle('team_deleted', () => departTeam(teamId)),
    // Each part fails alone and says so; reconcile also queues orphaned moved copies.
    sweep: async () => {
      let pairs = 0
      const reconciled = await sweepStep('reconcile', async () => {
        pairs = await reconcileDepartures()
        await queueOrphanedCopies()
      })
      const revoking = available()
      const revoked =
        !revoking ||
        (await sweepStep('revoke', async () => {
          await processRevocations()
          await revokePending({ cancelled: true }, EXPIRED_SWEEP_BATCH)
        }))

      if (reconciled && revoked) {
        logEvent('info', 'composio.departure.sweep_done', { pairs, revoking })
      }
    },
  }
}

let defaultDepartures: ReturnType<typeof createComposioDepartures> | undefined

function departuresStore() {
  defaultDepartures ??= createComposioDepartures()

  return defaultDepartures
}

/** Called after a member leaves or is removed from a team. Never throws. */
export const revokeComposioOnDeparture = (
  teamId: string,
  userId: string,
  via: 'team_leave' | 'team_removal',
) => departuresStore().memberLeft(teamId, userId, via)

/** Called after a team is deleted, by its owner or by an operator. Never throws. */
export const revokeComposioOnTeamDeletion = (teamId: string) =>
  departuresStore().teamDeleted(teamId)

/** The departure part of the periodic sweep, run whether or not the catalog is on. */
export const sweepComposioDepartures = () => departuresStore().sweep()
