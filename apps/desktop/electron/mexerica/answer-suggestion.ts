import { AtlasHttpError, callJson, teamQuery } from '../agent/http.ts'

import type { AnswerSuggestion } from '../../shared/mexerica/answer-suggestion.ts'

const path = (sessionId: string, requestId: string, teamId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/decisions/${encodeURIComponent(requestId)}/suggestion${teamQuery(teamId)}`

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const nonblank = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max

function offeredAnswer(value: Record<string, unknown>) {
  const { text, choices } = value

  return text === undefined
    ? Array.isArray(choices) &&
        choices.length > 0 &&
        choices.length <= 10 &&
        choices.every((choice: unknown) => nonblank(choice, 300))
    : nonblank(text, 280) && choices === undefined
}

function parseSuggestion(reply: unknown): AnswerSuggestion | null {
  if (!record(reply) || !record(reply.suggestion)) return null
  const { suggestion, version } = reply
  const { requestId, answeredAt } = suggestion

  if (
    !nonblank(requestId, 200) ||
    typeof answeredAt !== 'string' ||
    !Number.isFinite(Date.parse(answeredAt)) ||
    new Date(answeredAt).toISOString() !== answeredAt.replace(/(:\d{2})Z$/u, '$1.000Z') ||
    !offeredAnswer(suggestion)
  )
    return null
  if ('source' in suggestion)
    return version === 2 &&
      suggestion.source === 'request' &&
      /^request-period:[0-9a-f]{64}$/u.test(requestId) &&
      nonblank(suggestion.citation, 280) &&
      (!Array.isArray(suggestion.choices) || suggestion.choices.length <= 2)
      ? (suggestion as AnswerSuggestion)
      : null

  return (version === 1 || version === 2) &&
    typeof suggestion.sessionId === 'string' &&
    typeof suggestion.question === 'string' &&
    (suggestion.title === undefined || typeof suggestion.title === 'string')
    ? (suggestion as AnswerSuggestion)
    : null
}

/** Null when there is nothing to suggest, also on a server from before suggestions (404). */
export async function answerSuggestion(
  sessionId: string,
  requestId: string,
  teamId: string,
): Promise<AnswerSuggestion | null> {
  try {
    const reply = await callJson<unknown>(
      'GET',
      `${path(sessionId, requestId, teamId)}&suggestionVersion=2`,
    )

    return parseSuggestion(reply)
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
