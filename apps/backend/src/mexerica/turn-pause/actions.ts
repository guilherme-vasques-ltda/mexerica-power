// MEP-1574: the three ways out of a pause. Each takes the pause with one conditional update before
// it does anything, so a double click, a reload, or a Stop at the same moment has one effect, and
// whoever loses is told what happened instead of acting twice. An action that fails before it had
// any effect gives the pause back.
import { logError, logEvent } from '@/lib/observability'

import { pauseNoteId } from './actor'
import { pauseEnded } from './ended'
import { continueNote, reassignNote } from './messages'
import { currentPause } from './recovery'
import {
  decidedStatus,
  findTurnPause,
  finishTurnPause,
  reopenTurnPause,
  settleTurnPause,
} from './store'

import type { TurnPause, TurnPauseUnderway } from './store'
import type { AgentConversation } from '@/lib/agent/db'

export type PauseOutcome =
  | { kind: 'done' | 'already'; pause: TurnPause }
  | { kind: 'conflict'; pause: TurnPause }
  | { kind: 'expired' | 'missing' }

export type ReassignCandidate = { sessionId: string; title: string; avatar?: string }

type TurnData = {
  /** The conversation's owner, whose session the turn runs on. */
  userId: string
  /** The person who pressed the button: the turn runs as them, as a send of theirs would. */
  actorUserId: string
  teamId: string
  targetSessionId: string
  messageId: string
  locale: string
  speaksIn?: string
}

export type PauseActionDeps = {
  now: () => Date
  /** Ends what is left of the paused turn, and only of it: a turn that began since goes on. */
  stop: (conversation: AgentConversation, pause: TurnPause, actorUserId: string) => Promise<unknown>
  /** Queues a system note as a turn of the target conversation, without waiting for the turn to end. */
  startTurn: (data: TurnData, target: AgentConversation, text: string) => Promise<unknown>
  /** The Bots of the pause's group the person may see and act on, besides the paused one. */
  candidates: (pause: TurnPause, actorId: string) => Promise<ReassignCandidate[]>
  /** The queue of a conversation may start again: the pause that held it is over. */
  released: (conversation: AgentConversation) => void
  /** The conversation of a candidate, as the person may see it. */
  readTarget: (
    sessionId: string,
    actorId: string,
    teamId: string,
  ) => Promise<AgentConversation | null>
}

/** Takes the pause for an effect: the one caller that gets it back holds the effect until it ends. */
async function claim(
  sessionId: string,
  id: string,
  to: TurnPauseUnderway,
  by: { userId: string; targetSessionId?: string },
  deps: Pick<PauseActionDeps, 'now'>,
): Promise<PauseOutcome> {
  await currentPause(sessionId, deps.now())
  const won = await settleTurnPause(id, to, { ...by, via: 'button' }, deps.now())

  if (won) return { kind: 'done', pause: won }
  const current = await findTurnPause(id)

  if (!current) return { kind: 'missing' }
  if (decidedStatus(current.status) === decidedStatus(to))
    return { kind: 'already', pause: current }
  if (current.status === 'paused') return { kind: 'expired' }

  return { kind: 'conflict', pause: current }
}

const record = (name: string, pause: TurnPause, actorId: string) =>
  logEvent('info', `agent.turn_pause.${name}`, {
    pause_id: pause._id,
    session_id: pause.sessionId,
    team_id: pause.teamId,
    user_id: actorId,
    code: pause.code,
  })

/** The effect is done: the pause is decided for good, and the queue it held may go on. */
async function finished(
  conversation: AgentConversation,
  pause: TurnPause,
  name: 'resumed' | 'reassigned' | 'cancelled',
  actorId: string,
  deps: Pick<PauseActionDeps, 'released'>,
): Promise<PauseOutcome> {
  // The work ended here, or went to another Bot: a Berga step does not start it again.
  if (name !== 'resumed') pauseEnded(pause)
  const decided = await finishTurnPause(pause).catch((error: unknown) => {
    logError('agent.turn_pause.finish_failed', error, { pause_id: pause._id })

    return null
  })

  record(name, pause, actorId)
  deps.released(conversation)

  return { kind: 'done', pause: decided ?? { ...pause, status: name } }
}

async function undoOnFailure(pause: TurnPause, error: unknown): Promise<never> {
  await reopenTurnPause(pause).catch((reopenError: unknown) => {
    logError('agent.turn_pause.reopen_failed', reopenError, { pause_id: pause._id })
  })
  throw error
}

const localeOf = (conversation: AgentConversation) => conversation.metadata?.locale ?? 'en-US'

export async function cancelPause(
  conversation: AgentConversation,
  pauseId: string,
  actorId: string,
  deps: PauseActionDeps,
): Promise<PauseOutcome> {
  const outcome = await claim(
    conversation.sessionId,
    pauseId,
    'cancelling',
    { userId: actorId },
    deps,
  )

  if (outcome.kind !== 'done') return outcome
  try {
    await deps.stop(conversation, outcome.pause, actorId)
  } catch (error) {
    return undoOnFailure(outcome.pause, error)
  }

  return finished(conversation, outcome.pause, 'cancelled', actorId, deps)
}

export async function continuePause(
  conversation: AgentConversation,
  pauseId: string,
  actorId: string,
  deps: PauseActionDeps,
): Promise<PauseOutcome> {
  const outcome = await claim(
    conversation.sessionId,
    pauseId,
    'resuming',
    { userId: actorId },
    deps,
  )

  if (outcome.kind !== 'done') return outcome
  try {
    await deps.startTurn(
      {
        userId: conversation.userId,
        actorUserId: actorId,
        teamId: outcome.pause.teamId,
        targetSessionId: conversation.sessionId,
        messageId: pauseNoteId(outcome.pause._id, 'continue'),
        locale: localeOf(conversation),
        ...(outcome.pause.channelId ? { speaksIn: outcome.pause.channelId } : {}),
      },
      conversation,
      continueNote(outcome.pause),
    )
  } catch (error) {
    return undoOnFailure(outcome.pause, error)
  }

  return finished(conversation, outcome.pause, 'resumed', actorId, deps)
}

export async function reassignPause(
  conversation: AgentConversation,
  pauseId: string,
  targetSessionId: string,
  actorId: string,
  deps: PauseActionDeps,
): Promise<PauseOutcome | { kind: 'not_allowed' }> {
  await currentPause(conversation.sessionId, deps.now())
  const pause = await findTurnPause(pauseId)

  if (!pause) return { kind: 'missing' }
  if (pause.status !== 'paused') {
    return decidedStatus(pause.status) === 'reassigned' && pause.targetSessionId === targetSessionId
      ? { kind: 'already', pause }
      : { kind: 'conflict', pause }
  }
  const allowed = (await deps.candidates(pause, actorId)).some(
    (candidate) => candidate.sessionId === targetSessionId,
  )
  const target = allowed ? await deps.readTarget(targetSessionId, actorId, pause.teamId) : null

  if (!allowed || !target || !pause.channelId) return { kind: 'not_allowed' }
  const outcome = await claim(
    conversation.sessionId,
    pauseId,
    'reassigning',
    { userId: actorId, targetSessionId },
    deps,
  )

  if (outcome.kind !== 'done') return outcome
  try {
    await deps.startTurn(
      {
        userId: target.userId,
        actorUserId: actorId,
        teamId: pause.teamId,
        targetSessionId: target.sessionId,
        messageId: pauseNoteId(pause._id, 'reassign'),
        locale: localeOf(target),
        speaksIn: pause.channelId,
      },
      target,
      reassignNote(pause),
    )
  } catch (error) {
    return undoOnFailure(outcome.pause, error)
  }

  return finished(conversation, outcome.pause, 'reassigned', actorId, deps)
}
