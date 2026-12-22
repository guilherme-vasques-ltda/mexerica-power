// MEP-1574: a Stop that meets an open pause takes it with the same conditional update as the
// buttons, so Stop and Continue (or Reassign) cannot both have their effect: the one that takes
// the pause acts, the other is told what happened and does nothing.
import { logError } from '@/lib/observability'

import { turnPauseActive } from './active'
import { pauseEnded } from './ended'
import { currentPause } from './recovery'
import { finishTurnPause, settleTurnPause } from './store'

import type { AgentConversation } from '@/lib/agent/db'

export type StopOfPause = {
  /** Who pressed Stop: the audit of the pause names them, not the conversation's owner. */
  actorUserId?: string
  /** False when Stop came with an agent's, a run's or a token's credential: it then decides nothing. */
  human?: boolean
  /** The Cancel that holds the pause makes this Stop itself: it owns the effect and is not arbitrated. */
  heldByPause?: boolean
}

export type StopAgainstPause = {
  /**
   * 'won': this Stop took the pause and goes on to stop the runtime. 'lost': a button or another
   * Stop took it first and holds the effect. 'none': nothing was paused.
   */
  outcome: 'won' | 'lost' | 'none'
  /** Called once the runtime was asked to stop: until then the queue stays held. */
  done: () => Promise<void>
}

const NOTHING_PAUSED: StopAgainstPause = { outcome: 'none', done: async () => {} }

/**
 * Off, nothing is read: the Stop is the one it always was. A lookup that fails never blocks a
 * Stop. Only a person's Stop decides a pause; any other credential stops the runtime and leaves
 * the pause for a person to decide.
 */
export async function arbitrateStopWithPause(
  conversation: Pick<AgentConversation, 'userId' | 'sessionId'>,
  who: StopOfPause = {},
): Promise<StopAgainstPause> {
  if (!turnPauseActive() || who.heldByPause || who.human === false) return NOTHING_PAUSED
  const { sessionId } = conversation
  const userId = who.actorUserId ?? conversation.userId
  const failed = (error: unknown) => {
    logError('agent.turn_pause.settle_failed', error, { session_id: sessionId })
  }

  try {
    const pause = await currentPause(sessionId)

    if (!pause) return NOTHING_PAUSED
    const held =
      pause.status === 'paused' &&
      (await settleTurnPause(pause._id, 'cancelling', { userId, via: 'stop' }))

    if (!held) return { ...NOTHING_PAUSED, outcome: 'lost' }

    return {
      outcome: 'won',
      done: async () => {
        pauseEnded(held)
        await finishTurnPause(held).catch(failed)
      },
    }
  } catch (error) {
    failed(error)

    return NOTHING_PAUSED
  }
}
