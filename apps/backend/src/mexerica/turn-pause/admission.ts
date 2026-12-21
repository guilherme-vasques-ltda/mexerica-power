// MEP-1574: while a turn is paused, the session waits for the person's decision. Only a message a
// person types can end it; whatever takes work off the queue or starts a turn by itself (a queued
// post, a Bot, a scheduled run) cannot decide for them and is held or refused.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { pauseHoldsQueue, settleOpenPauses } from './store'

/**
 * The chat channels. Their posts are answered by the handler that received them, and nothing
 * restarts that handler after a restart, so a pause could not keep a post for as long as it lasts.
 * They stay outside the pause: with it open, a channel's post goes the way it went before the
 * pause existed, and it neither waits for nor decides the person's choice.
 */
const CHANNEL_SOURCES = new Set(['slack', 'lark', 'discord', 'whatsapp'])

/** A message source ('slack') or a turn source ('slack.agent') of a chat channel. */
export const outsideThePause = (source: string | undefined) =>
  source !== undefined && CHANNEL_SOURCES.has(source.replace(/\.agent$/u, ''))

/** The queue of this session may not start anything: a pause holds it. */
export async function queueHeldByPause(sessionId: string, source?: string): Promise<boolean> {
  return (
    config.mexericaTurnPause.enabled &&
    !outsideThePause(source) &&
    (await pauseHoldsQueue(sessionId))
  )
}

/**
 * Whether a turn's own start is a person's decision: only a message typed in the signed-in app is.
 * A channel's post, a Bot's turn and a bridge's turn claim a human sender, but that proves no one
 * sat at the app, and a token's or an agent's credential is no person's.
 */
export const startedByPerson = (turn: { humanTurn?: boolean; signedIn?: boolean }) =>
  turn.humanTurn === true && turn.signedIn === true

/**
 * Called as a turn begins. A person's own message carries the work on and ends the pause; any
 * other start is refused while it lasts, except a chat channel's, which the pause leaves alone. A lookup that fails never blocks the turn.
 */
export async function admitTurnToPause(args: {
  sessionId: string
  actorUserId: string
  byPerson: boolean
  /** The turn source: a chat channel's turn is not part of the pause. */
  source?: string
}): Promise<void> {
  if (!config.mexericaTurnPause.enabled || outsideThePause(args.source)) return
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
