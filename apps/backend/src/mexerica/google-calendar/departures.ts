import { logEvent } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { sweepAgentGrants } from './agent-auth'
import { eraseWhere, retryRevocations, sweepAbandoned } from './connections'
import { calendarFeeds } from './feeds/store'
import { googleCalendarConnections, googleCalendarPending, ready } from './store'

import type { ConnectionDeps } from './connections'

const SWEEP_EVERY_MS = 5 * 60_000
const ROUNDS = 10

/** After a member leaves or is removed: every calendar connection of theirs there is revoked. */
export async function revokeGoogleCalendarOnDeparture(
  teamId: string,
  userId: string,
  deps: ConnectionDeps = {},
) {
  try {
    await eraseWhere({ teamId, userId }, deps)
  } catch (error) {
    logEvent('warn', 'google_calendar.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/** Rows of someone no longer in the team, or of an earlier entry of someone who came back. */
export async function reconcileDepartures(deps: ConnectionDeps = {}): Promise<number> {
  await ready()
  const group = [{ $group: { _id: { teamId: '$teamId', userId: '$userId' } } }]
  const pairs = new Map<string, { teamId: string; userId: string }>()

  for (const collection of [
    googleCalendarConnections(),
    googleCalendarPending(),
    calendarFeeds(),
  ]) {
    for (const { _id } of await collection
      .aggregate<{ _id: { teamId: string; userId: string } }>(group)
      .toArray())
      pairs.set(`${_id.teamId}:${_id.userId}`, _id)
  }
  let erased = 0

  for (const { teamId, userId } of pairs.values()) {
    const membership = membershipIn(await teamMembers(teamId), userId)

    if (membership.state === 'ended') {
      await eraseWhere({ teamId, userId }, deps)
      erased++
      continue
    }
    if (membership.state !== 'active' || membership.entries === 1) continue
    const older = { teamId, userId, membership: { $ne: membership.generation } }

    if (
      (await googleCalendarConnections().countDocuments(older, { limit: 1 })) +
      (await googleCalendarPending().countDocuments(older, { limit: 1 })) +
      (await calendarFeeds().countDocuments(older, { limit: 1 }))
    ) {
      await eraseWhere(older, deps)
      erased++
    }
  }
  if (erased > 0) logEvent('warn', 'google_calendar.departure.reconciled', { pairs: erased })

  return erased
}

export async function sweepGoogleCalendar(deps: ConnectionDeps = {}) {
  for (let round = 0; round < ROUNDS; round++) {
    if ((await sweepAbandoned(deps)) === 0) break
  }
  await retryRevocations(deps)
  await sweepAgentGrants(deps)
  await reconcileDepartures(deps)
}

export function startGoogleCalendarSweep(
  sweep = () => sweepGoogleCalendar(),
  firstAfterMs = 30_000,
) {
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
