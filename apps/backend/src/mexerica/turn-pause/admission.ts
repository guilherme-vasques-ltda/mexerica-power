// MEP-1574: while a turn is paused, the session waits for the person's decision. This is the one
// place that says what may go on meanwhile; every way a turn starts or takes work off the queue
// asks here.
import { SLACK_CHANNEL_SENDER_PREFIX } from '@/lib/agent/db/channel-notes'
import { heldOnPi, piHeldConversation } from '@/mexerica/engine/pi-switch'
import { refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { logError } from '@/lib/observability'

import { turnPauseActive } from './active'
import { isPauseNote, pauseNoteId } from './actor'
import { currentPause } from './recovery'
import { settleOpenPauses } from './store'

import type { TurnPause, TurnPauseStatus } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type Queued = Pick<PendingUserMessage, 'id' | 'source' | 'metadata'>

/**
 * The chat channels. Their posts are answered by the handler that received them, and nothing
 * restarts that handler after a restart, so a pause could not keep a post for as long as it lasts.
 * They stay outside the pause: with it open, a channel's post goes the way it went before the
 * pause existed, and it neither waits for nor decides the person's choice.
 */
const CHANNEL_SOURCES: readonly string[] = ['slack', 'lark', 'discord', 'whatsapp']

/**
 * A chat channel's message ('slack'), its turn ('slack.agent'), or the notice of a linked Slack or
 * Telegram chat. The server alone writes a notice's source and sender (channelNoticeSender).
 */
export const outsideThePause = ({ source, metadata }: Omit<Queued, 'id'>) =>
  CHANNEL_SOURCES.includes(source.replace(/\.agent$/u, '')) ||
  (source === 'agent.resource' &&
    metadata?.sender?.type === 'system' &&
    metadata.sender.id.startsWith(SLACK_CHANNEL_SENDER_PREFIX))

export type PauseGate = {
  /** `model_off`: no pause, but the model is gone until somebody chooses another (pi-switch). */
  status: TurnPauseStatus | 'model_off'
  /** Whether this message may run, or join a turn, while the pause lasts. */
  admits: (message: Queued) => boolean
  /** The sources a channel's turn may take off the queue with it. */
  sources: readonly string[]
}

/** The turn a Continue is starting: the one thing of the pause's own that goes ahead of its end. */
const isItsEffect = (pause: TurnPause, message: Queued) =>
  pause.status === 'resuming' &&
  isPauseNote(message) &&
  message.id === pauseNoteId(pause._id, 'continue')

/** What holds this session back, or null when nothing does. */
export async function pauseGate(
  sessionId: string,
  /** The conversation, where the caller has just read it. */
  known?: Parameters<typeof heldOnPi>[0],
): Promise<PauseGate | null> {
  if (await (known ? heldOnPi(known) : piHeldConversation(sessionId)))
    return { status: 'model_off', admits: outsideThePause, sources: CHANNEL_SOURCES }
  const pause = turnPauseActive() ? await currentPause(sessionId) : null

  return (
    pause && {
      status: pause.status,
      admits: (message) => outsideThePause(message) || isItsEffect(pause, message),
      sources: CHANNEL_SOURCES,
    }
  )
}

/** Whether a pause keeps this message from running now. */
export async function heldByPause(sessionId: string, message: Queued): Promise<boolean> {
  const gate = await pauseGate(sessionId)

  return gate !== null && !gate.admits(message)
}

/**
 * Whether a pause keeps a send from the app waiting. What a person types in the signed-in app
 * decides an open pause, so it goes on; while a button's effect is under way it waits its turn.
 */
export async function sendHeldByPause(sessionId: string, signedIn: boolean): Promise<boolean> {
  const gate = await pauseGate(sessionId)

  return gate !== null && !(signedIn && gate.status === 'paused')
}

/**
 * A person's own message carries the work on: the open pause ends. Never stops the message. True
 * when there was one to end. With `channelId`, only a pause of that chat ends.
 */
export async function endPauseByMessage(
  sessionId: string,
  actorUserId: string,
  channelId?: string,
): Promise<boolean> {
  if (!turnPauseActive()) return false

  return settleOpenPauses(
    sessionId,
    'resumed',
    { userId: actorUserId, via: 'message' },
    new Date(),
    channelId,
  ).then(
    (ended) => ended > 0,
    (error: unknown) => {
      logError('agent.turn_pause.settle_failed', error, { session_id: sessionId })

      return false
    },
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
 * Called as a turn begins. A person's own message ends the pause; any other start the pause does
 * not admit is refused as a busy session is, so its sender or the queue tries again later. A
 * lookup that fails never blocks the turn.
 */
export async function admitTurnToPause(args: {
  sessionId: string
  actorUserId: string
  byPerson: boolean
  /** The turn source, and the message that starts it. */
  source?: string
  input?: { id: string; metadata?: unknown }
}): Promise<void> {
  const { sessionId, source = '', input } = args

  if (args.byPerson) {
    await endPauseByMessage(sessionId, args.actorUserId)

    return
  }
  const gate = await pauseGate(sessionId).catch((error: unknown) => {
    logError('agent.turn_pause.settle_failed', error, { session_id: sessionId })

    return null
  })

  if (
    !gate ||
    gate.admits({ id: input?.id ?? '', source, metadata: input?.metadata as Queued['metadata'] })
  )
    return
  throw refusal('This turn is paused until a person decides.')
}
