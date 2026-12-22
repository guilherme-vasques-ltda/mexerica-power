import { AtlasHttpError, callJson, teamQuery } from '../agent/http.ts'

import type { AnswerSuggestion } from '../../shared/mexerica/answer-suggestion.ts'

const path = (sessionId: string, requestId: string, teamId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(requestId)}/suggestion${teamQuery(teamId)}`

/** Null when there is nothing to suggest, also on a server from before suggestions (404). */
export async function answerSuggestion(
  sessionId: string,
  requestId: string,
  teamId: string,
): Promise<AnswerSuggestion | null> {
  try {
    const reply = await callJson<{ version?: number; suggestion?: AnswerSuggestion | null }>(
      'GET',
      path(sessionId, requestId, teamId),
    )

    return reply.version === 1 ? (reply.suggestion ?? null) : null
  } catch (error) {
    if (error instanceof AtlasHttpError && [403, 404].includes(error.status)) return null
    throw error
  }
}

export function muteAnswerSuggestion(
  sessionId: string,
  requestId: string,
  teamId: string,
  muted: boolean,
): Promise<{ ok: boolean; muted: boolean }> {
  return callJson('POST', path(sessionId, requestId, teamId), { muted })
}
