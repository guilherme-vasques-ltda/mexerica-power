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
      `${path(sessionId, requestId, teamId)}&suggestionVersion=2`,
    )

    const suggestion = reply.suggestion

    if (!suggestion) return null
    if ('source' in suggestion)
      return reply.version === 2 && suggestion.source === 'request' ? suggestion : null

    return (reply.version === 1 || reply.version === 2) && typeof suggestion.question === 'string'
      ? suggestion
      : null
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
  requestSource?: string,
): Promise<{ ok: boolean; muted: boolean }> {
  return callJson('POST', path(sessionId, requestId, teamId), {
    muted,
    ...(requestSource ? { requestSource } : {}),
  })
}
