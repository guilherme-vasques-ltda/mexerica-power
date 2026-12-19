import { logEvent } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { eraseWhere } from './connections'
import { sweepAbandoned } from './grants'
import { officialMcpConnections, officialMcpPending, ready } from './store'

import type { FlowDeps } from './grants'

const SWEEP_EVERY_MS = 5 * 60_000
const ABANDONED_ROUNDS = 10

/**
 * Called after a member leaves or is removed: every sign-in and connection of theirs in the
 * team is closed and revoked at the provider. Never throws; the sweep finishes what fails.
 */
export async function revokeOfficialMcpOnDeparture(
  teamId: string,
  userId: string,
  deps: FlowDeps = {},
) {
  try {
    await eraseWhere({ teamId, userId }, deps)
  } catch (error) {
    logEvent('warn', 'official_mcp.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/**
 * Finds what a departure did not reach: a row of someone no longer in the team, of a deleted
 * team, or of an earlier entry of someone who joined again. A team this server does not know
 * is left to the team erasure.
 */
export async function reconcileDepartures(deps: FlowDeps = {}): Promise<number> {
  await ready()
  const group = [{ $group: { _id: { teamId: '$teamId', userId: '$userId' } } }]
  const pairs = new Map<string, { teamId: string; userId: string }>()

  for (const collection of [officialMcpConnections(), officialMcpPending()]) {
    for (const { _id } of await collection
      .aggregate<{ _id: { teamId: string; userId: string } }>(group)
      .toArray())
      pairs.set(`${_id.teamId}:${_id.userId}`, _id)
  }
  let erased = 0

  for (const { teamId, userId } of pairs.values()) {
    const membership = membershipIn(await teamMembers(teamId), userId)

    if (membership.state !== 'active') {
      if (membership.state === 'ended') {
        await eraseWhere({ teamId, userId }, deps)
        erased++
      }
      continue
    }
    const older = { teamId, userId, membership: { $ne: membership.generation } }

    if (membership.entries === 1) continue
    if (
      (await officialMcpConnections().countDocuments(older, { limit: 1 })) +
      (await officialMcpPending().countDocuments(older, { limit: 1 }))
    ) {
      await eraseWhere(older, deps)
      erased++
    }
  }
  if (erased > 0) logEvent('warn', 'official_mcp.departure.reconciled', { pairs: erased })

  return erased
}

/** Abandoned sign-ins and missed departures, whether or not anyone signs in again. */
export async function sweepOfficialMcp(deps: FlowDeps = {}) {
  for (let round = 0; round < ABANDONED_ROUNDS; round++) {
    if ((await sweepAbandoned(deps)) === 0) break
  }
  await reconcileDepartures(deps)
}

export function startOfficialMcpSweep(sweep = () => sweepOfficialMcp(), firstAfterMs = 30_000) {
  const tick = () => void sweep().catch(() => undefined)
  const first = setTimeout(tick, firstAfterMs)
  const timer = setInterval(tick, SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
