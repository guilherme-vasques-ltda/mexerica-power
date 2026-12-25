import { logEvent } from '@/lib/observability'

import { membershipIn, teamMembers } from '../composio-departure-marks'

import { todoistAvailable } from './availability'
import { eraseWhere } from './connections'
import { ready, todoistConnections } from './store'
import { runDue } from './sync/round'

const SWEEP_EVERY_MS = 60_000
/** Departures already erase on the spot; this only catches what was missed. */
const RECONCILE_EVERY = 5

/** After a member leaves or is removed: their Todoist in that team is disconnected. */
export async function removeTodoistOnDeparture(teamId: string, userId: string) {
  try {
    await eraseWhere({ teamId, userId })
  } catch (error) {
    logEvent('warn', 'todoist.departure.deferred', {
      errorName: error instanceof Error ? error.name : 'unknown',
    })
  }
}

/** Connections of someone no longer in the team, or of an earlier entry of someone who came back. */
export async function reconcileTodoistDepartures(): Promise<number> {
  await ready()
  let erased = 0

  for (const { _id } of await todoistConnections()
    .aggregate<{ _id: { teamId: string; userId: string } }>([
      { $group: { _id: { teamId: '$teamId', userId: '$userId' } } },
    ])
    .toArray()) {
    const membership = membershipIn(await teamMembers(_id.teamId), _id.userId)

    if (membership.state === 'ended') {
      await eraseWhere(_id)
      erased++
    } else if (membership.state === 'active') {
      const older = { ..._id, membership: { $ne: membership.generation } }

      if (await todoistConnections().countDocuments(older, { limit: 1 })) {
        await eraseWhere(older)
        erased++
      }
    }
  }

  return erased
}

export function startTodoistSweep(firstAfterMs = 30_000) {
  let busy = false
  let turn = 0
  const tick = async () => {
    if (busy || !todoistAvailable()) return
    busy = true
    try {
      if (turn++ % RECONCILE_EVERY === 0) await reconcileTodoistDepartures()
      await ready()
      await runDue()
    } catch (error) {
      logEvent('warn', 'todoist.sweep_failed', {
        errorName: error instanceof Error ? error.name : 'unknown',
      })
    } finally {
      busy = false
    }
  }
  const first = setTimeout(() => void tick(), firstAfterMs)
  const timer = setInterval(() => void tick(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
