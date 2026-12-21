// MEP-1574: while a turn is paused, the session waits for the person's decision. Only a message a
// person types can end it; whatever takes work off the queue or starts a turn by itself (a queued
// post, a Bot, a scheduled run) cannot decide for them and is held or refused.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { pauseHoldsQueue, settleOpenPauses } from './store'

/** The queue of this session may not start anything: a pause holds it. */
export async function queueHeldByPause(sessionId: string): Promise<boolean> {
  return config.mexericaTurnPause.enabled && (await pauseHoldsQueue(sessionId))
}

/**
 * Called as a turn begins. A person's own message carries the work on and ends the pause; any
 * other start is refused while it lasts. A lookup that fails never blocks the turn.
 */
export async function admitTurnToPause(args: {
  sessionId: string
  actorUserId: string
  byPerson: boolean
}): Promise<void> {
  if (!config.mexericaTurnPause.enabled) return
  try {
    if (args.byPerson) {
      await settleOpenPauses(args.sessionId, 'resumed', {
        userId: args.actorUserId,
        via: 'message',
      })

      return
    }
    if (!(await pauseHoldsQueue(args.sessionId))) return
  } catch (error) {
    logError('agent.turn_pause.settle_failed', error, { session_id: args.sessionId })

    return
  }
  throw new AppError(409, 'turn_paused', 'This turn is paused until a person decides.')
}
