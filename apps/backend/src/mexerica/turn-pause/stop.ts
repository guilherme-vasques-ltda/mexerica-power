// MEP-1574: a Stop that meets an open pause takes it with the same conditional update as the
// buttons, so Stop and Continue (or Reassign) cannot both have their effect: the one that takes
// the pause acts, the other is told what happened and does nothing.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { settleOpenPauses, stopAgainstPause } from './store'

import type { AgentConversation } from '@/lib/agent/db'

/** Off, nothing is read: the Stop is the one it always was. A lookup that fails never blocks a Stop. */
export async function arbitrateStopWithPause(
  conversation: Pick<AgentConversation, 'userId' | 'sessionId'>,
): Promise<'won' | 'lost' | 'none'> {
  if (!config.mexericaTurnPause.enabled) return 'none'
  const { userId, sessionId } = conversation

  try {
    const outcome = await stopAgainstPause(sessionId, userId)

    await settleOpenPauses(sessionId, 'cancelled', { userId, via: 'stop' })

    return outcome
  } catch (error) {
    logError('agent.turn_pause.settle_failed', error, { session_id: sessionId })

    return 'none'
  }
}
