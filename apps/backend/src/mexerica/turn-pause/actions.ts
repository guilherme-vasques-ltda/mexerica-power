// MEP-1574: the three ways out of a pause. Each takes the pause with one conditional update before
// it does anything, so a double click, a reload, or a Stop at the same moment has one effect, and
// whoever loses is told what happened instead of acting twice. An action that fails before it had
// any effect gives the pause back.
import { logError, logEvent } from '@/lib/observability'

import { continueNote, reassignNote } from './messages'
import { findTurnPause, markPauseTurnStarted, reopenTurnPause, settleTurnPause } from './store'

import type { TurnPause, TurnPauseStatus } from './store'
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
  /** The conversation's own Stop. */
  stop: (conversation: AgentConversation) => Promise<unknown>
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

async function settle(
  id: string,
  to: Exclude<TurnPauseStatus, 'paused'>,
  by: { userId: string; targetSessionId?: string },
  deps: Pick<PauseActionDeps, 'now'>,
): Promise<PauseOutcome> {
  const won = await settleTurnPause(id, to, { ...by, via: 'button' }, deps.now())

  if (won) return { kind: 'done', pause: won }
  const current = await findTurnPause(id)

  if (!current) return { kind: 'missing' }
  if (current.status === to) return { kind: 'already', pause: current }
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

async function undoOnFailure(pause: TurnPause, error: unknown): Promise<never> {
  await reopenTurnPause(pause._id, pause.status).catch((reopenError: unknown) => {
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
  const outcome = await settle(pauseId, 'cancelled', { userId: actorId }, deps)

  if (outcome.kind !== 'done') return outcome
  record('cancelled', outcome.pause, actorId)
  await deps.stop(conversation)

  return outcome
}

export async function continuePause(
  conversation: AgentConversation,
  pauseId: string,
  actorId: string,
  deps: PauseActionDeps,
): Promise<PauseOutcome> {
  const outcome = await settle(pauseId, 'resumed', { userId: actorId }, deps)

  if (outcome.kind !== 'done') return outcome
  try {
    await deps.startTurn(
      {
        userId: conversation.userId,
        actorUserId: actorId,
        teamId: outcome.pause.teamId,
        targetSessionId: conversation.sessionId,
        messageId: `turn-pause-${outcome.pause._id}-continue`,
        locale: localeOf(conversation),
      },
      conversation,
      continueNote(outcome.pause),
    )
  } catch (error) {
    return undoOnFailure(outcome.pause, error)
  }
  await markPauseTurnStarted(outcome.pause._id).catch((error: unknown) => {
    logError('agent.turn_pause.mark_failed', error, { pause_id: outcome.pause._id })
  })
  record('resumed', outcome.pause, actorId)

  return outcome
}

export async function reassignPause(
  conversation: AgentConversation,
  pauseId: string,
  targetSessionId: string,
  actorId: string,
  deps: PauseActionDeps,
): Promise<PauseOutcome | { kind: 'not_allowed' }> {
  const pause = await findTurnPause(pauseId)

  if (!pause) return { kind: 'missing' }
  if (pause.status !== 'paused') {
    return pause.status === 'reassigned' && pause.targetSessionId === targetSessionId
      ? { kind: 'already', pause }
      : { kind: 'conflict', pause }
  }
  const allowed = (await deps.candidates(pause, actorId)).some(
    (candidate) => candidate.sessionId === targetSessionId,
  )
  const target = allowed ? await deps.readTarget(targetSessionId, actorId, pause.teamId) : null

  if (!allowed || !target || !pause.channelId) return { kind: 'not_allowed' }
  const outcome = await settle(pauseId, 'reassigned', { userId: actorId, targetSessionId }, deps)

  if (outcome.kind !== 'done') return outcome
  try {
    await deps.startTurn(
      {
        userId: target.userId,
        actorUserId: actorId,
        teamId: pause.teamId,
        targetSessionId: target.sessionId,
        messageId: `turn-pause-${pause._id}-reassign`,
        locale: localeOf(target),
        speaksIn: pause.channelId,
      },
      target,
      reassignNote(pause),
    )
  } catch (error) {
    return undoOnFailure(outcome.pause, error)
  }
  record('reassigned', outcome.pause, actorId)
  deps.released(conversation)

  return outcome
}
