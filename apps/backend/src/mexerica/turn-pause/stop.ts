// MEP-1574: a Stop that meets an open pause takes it with the same conditional update as the
// buttons, so Stop and Continue (or Reassign) cannot both have their effect: the one that takes
// the pause acts, the other is told what happened and does nothing.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { settleOpenPauses, stopAgainstPause } from './store'

import type { AgentConversation } from '@/lib/agent/db'

export type StopOfPause = {
  /** Who pressed Stop: the audit of the pause names them, not the conversation's owner. */
  actorUserId?: string
  /** False when Stop came with an agent's, a run's or a token's credential: it then decides nothing. */
  human?: boolean
  /** The Cancel that holds the pause makes this Stop itself: it owns the effect and is not arbitrated. */
  heldByPause?: boolean
}

/**
 * Off, nothing is read: the Stop is the one it always was. A lookup that fails never blocks a
 * Stop. Only a person's Stop decides a pause; any other credential stops the runtime and leaves
 * the pause for a person to decide.
 */
export async function arbitrateStopWithPause(
  conversation: Pick<AgentConversation, 'userId' | 'sessionId'>,
  who: StopOfPause = {},
): Promise<'won' | 'lost' | 'none'> {
  if (!config.mexericaTurnPause.enabled || who.heldByPause || who.human === false) return 'none'
  const { sessionId } = conversation
  const userId = who.actorUserId ?? conversation.userId

  try {
    const outcome = await stopAgainstPause(sessionId, userId)

    await settleOpenPauses(sessionId, 'cancelled', { userId, via: 'stop' })

    return outcome
  } catch (error) {
    logError('agent.turn_pause.settle_failed', error, { session_id: sessionId })

    return 'none'
  }
}
