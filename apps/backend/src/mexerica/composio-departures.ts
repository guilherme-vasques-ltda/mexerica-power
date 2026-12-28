import { departPair, departureIndexes } from './composio-departure-pair'

import type { Departed } from './composio-departure-pair'

import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { logEvent } from '@/lib/observability'
import { composioRevoker } from './composio-connection-revoke'
import {
  composioConnections,
  deleteComposioAccountWith,
  EXPIRED_SWEEP_BATCH,
  pendingConnections,
} from './composio-connections'
import {
  ANY_CASE,
  authorized,
  endedRows,
  membershipIn,
  normalizeId,
  teamMembers,
  unboundRows,
} from './composio-departure-marks'
import { queueOrphanedCopies } from './composio-google-migrated'
import { departureRevoker, sweepStep } from './composio-revocation-queue'
import { notErased } from './live-teams'
import type { Request } from './composio-connections'
import type { DepartureVia } from './composio-departure-marks'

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
