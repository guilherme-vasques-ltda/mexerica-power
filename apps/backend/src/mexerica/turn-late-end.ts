// Mexerica (MEP-1627): how a turn ended when the connection to its runtime dropped midway. The
// runtime keeps running it and says so once: the snapshot that ends it, on the session it left.
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { firesBySlot } from '@/lib/agent/trigger-missed-runs'
import { logError } from '@/lib/observability'

import { enqueueCompletedSlots } from './routine-notices/completed'
import { endedWell, recordGoodRuns } from './trigger-good-run'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'
import type { Delivered } from '@/lib/agent/trigger-missed-runs'

const WAIT_MS = 24 * 3_600_000

type End = { outcome: unknown } | 'dropped' | 'unknown'
type Snapshot = { state?: unknown; lastOutcome?: unknown }

function endOnThisConnection(session: TeamSession): Promise<End> {
  const { client, openabSessionId } = session

  return new Promise((resolve) => {
    const stops: (() => void)[] = []
    const settle = (end: End) => {
      clearTimeout(timer)
      for (const stop of stops) stop()
      resolve(end)
    }
    const look = ({ state, lastOutcome }: Snapshot) => {
      // The outcome belongs to the last prompt taken, so a newer one hides this turn's.
      if (session.activeTurn) settle('unknown')
      else if (lastOutcome) settle({ outcome: lastOutcome })
      else if (state !== 'active') settle('unknown')
    }
    const timer = setTimeout(() => {
      settle('unknown')
    }, WAIT_MS)

    timer.unref()
    stops.push(
      client.onSessionUpdate(openabSessionId, (update) => {
        if (update.kind === 'agent' && update.update.kind === 'runtime-state')
          look(update.update.snapshot)
      }),
      client.onClosed(() => {
        settle('dropped')
      }),
      client.onRetired(() => {
        settle('dropped')
      }),
    )
    // It may have ended before the session was back. A failed read leaves it to the snapshots.
    client.getSessionExecutionState(openabSessionId).then(look, () => {})
  })
}

/** The outcome of the turn a dropped connection left running, or null when nothing proves one. */
async function lateOutcome(teamId: string, sessionId: string): Promise<unknown> {
  for (;;) {
    const session = sessionsByConversation.get(`${teamId}:${sessionId}`)

    if (!session?.reattached || !(await session.reattached.catch(() => false))) return null
    const end = await endOnThisConnection(session)

    if (end !== 'dropped') return end === 'unknown' ? null : end.outcome
  }
}

/** Records the fires of a turn whose connection dropped, once it is known to have run to its end. */
export async function recordLateGoodRuns(
  { teamId, targetSessionId }: { teamId: string; targetSessionId: string },
  messages: readonly Delivered[],
): Promise<void> {
  if (firesBySlot(messages).length === 0) return
  try {
    if (!endedWell(await lateOutcome(teamId, targetSessionId))) return
    await recordGoodRuns(messages)
    await enqueueCompletedSlots(targetSessionId, messages)
  } catch (error) {
    logError('mexerica.trigger.late_end_check_failed', error, { session_id: targetSessionId })
  }
}
