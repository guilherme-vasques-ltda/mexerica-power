import { logEvent } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { eraseWhere } from './connections'
import { syncDueHooks } from './hooks'
import { calendlyConnections, ready } from './store'

const SWEEP_EVERY_MS = 5 * 60_000

/** After a member leaves or is removed: every Calendly account of theirs there is removed. */
export async function removeCalendlyOnDeparture(teamId: string, userId: string) {
  try {
    await eraseWhere({ teamId, userId })
  } catch (error) {
    logEvent('warn', 'calendly.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/** Accounts of someone no longer in the team, or of an earlier entry of someone who came back. */
export async function reconcileDepartures(): Promise<number> {
  await ready()
  let erased = 0

  for (const { _id } of await calendlyConnections()
    .aggregate<{ _id: { teamId: string; userId: string } }>([
      { $group: { _id: { teamId: '$teamId', userId: '$userId' } } },
    ])
    .toArray()) {
    const membership = membershipIn(await teamMembers(_id.teamId), _id.userId)

    if (membership.state === 'ended') {
      await eraseWhere(_id)
      erased++
      continue
    }
    if (membership.state !== 'active') continue
    const older = { ..._id, membership: { $ne: membership.generation } }

    if (await calendlyConnections().countDocuments(older, { limit: 1 })) {
      await eraseWhere(older)
      erased++
    }
  }
  if (erased > 0) logEvent('warn', 'calendly.departure.reconciled', { pairs: erased })

  return erased
}

/** Departures first, then the booking notice subscriptions due a check or a new start. */
async function sweepAll() {
  await reconcileDepartures()
  await syncDueHooks()
}

export function startCalendlySweep(sweep = sweepAll, firstAfterMs = 30_000) {
  const tick = () => void sweep().catch(() => {})
  const first = setTimeout(tick, firstAfterMs)
  const timer = setInterval(tick, SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
