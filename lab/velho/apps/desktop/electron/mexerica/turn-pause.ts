// A paused turn (MEP-1574): talks to /agent/conversations/:id/mexerica-turn-pause in main.
import {
  NO_TURN_PAUSE_CAPABILITIES,
  parseChatTurnPauses,
  parseTurnPause,
  parseTurnPauseCapabilities,
} from '../../shared/mexerica/turn-pause.ts'
import { AtlasHttpError, callJson, teamQuery } from '../agent/http.ts'

import type {
  AwayBot,
  ChatTurnPause,
  PauseAction,
  PauseActionResult,
  TurnPause,
  TurnPauseCapabilities,
} from '../../shared/mexerica/turn-pause.ts'

const base = (sessionId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/mexerica-turn-pause`

/** What the server announces; an old server, or any failure, turns the card off. */
export async function readTurnPauseCapabilities(): Promise<TurnPauseCapabilities> {
  try {
    return parseTurnPauseCapabilities(
      await callJson('GET', '/agent/mexerica-turn-pause/capabilities'),
    )
  } catch {
    return NO_TURN_PAUSE_CAPABILITIES
  }
}

/** The open pause of a conversation, read from the server so a reload shows it again. */
export async function readTurnPause(sessionId: string, teamId?: string): Promise<TurnPause | null> {
  try {
    return parseTurnPause(await callJson('GET', `${base(sessionId)}${teamQuery(teamId)}`))
  } catch {
    return null
  }
}

/** The open pauses of a Bot's chat or a group. A failed read throws, so the cards on screen stay. */
export async function readChatTurnPauses(
  chatId: string,
  teamId?: string,
): Promise<(ChatTurnPause | AwayBot)[]> {
  return parseChatTurnPauses(await callJson('GET', `${base(chatId)}s${teamQuery(teamId)}`))
}

function failure(error: unknown): PauseActionResult {
  if (!(error instanceof AtlasHttpError)) return 'failed'
  if (error.status === 409) return 'settled'
  if (error.status === 410) return 'expired'
  if (error.status === 404) return 'gone'
  if (error.status === 403) return 'refused'

  return 'failed'
}

/** One of Continue, Cancel or Reassign; the server takes the pause once, so a second click is "already". */
export async function answerTurnPause(
  sessionId: string,
  pauseId: string,
  action: PauseAction,
  teamId?: string,
  targetSessionId?: string,
): Promise<PauseActionResult> {
  try {
    const answer = await callJson<{ ok?: boolean; already?: boolean }>(
      'POST',
      `${base(sessionId)}/${encodeURIComponent(pauseId)}/${action}${teamQuery(teamId)}`,
      action === 'reassign' ? { targetSessionId } : {},
    )

    return answer.already ? 'already' : 'done'
  } catch (error) {
    return failure(error)
  }
}

const ACTIONS: ReadonlySet<string> = new Set(['continue', 'cancel', 'reassign'])

/** The paused turn's IPC channels, spread into the app's (agent-channels.ts). */
export const turnPauseChannels = {
  'agent:mexericaTurnPauseCapabilities': () => readTurnPauseCapabilities(),
  'agent:mexericaTurnPause': (_e: unknown, sessionId: string, teamId?: string) =>
    readTurnPause(sessionId, teamId),
  'agent:mexericaChatTurnPauses': (_e: unknown, chatId: string, teamId?: string) =>
    readChatTurnPauses(chatId, teamId),
  'agent:mexericaAnswerTurnPause': (
    _e: unknown,
    sessionId: string,
    pauseId: string,
    action: string,
    teamId?: string,
    targetSessionId?: string,
  ): Promise<PauseActionResult> =>
    ACTIONS.has(action)
      ? answerTurnPause(sessionId, pauseId, action as PauseAction, teamId, targetSessionId)
      : Promise.resolve('failed'),
}
