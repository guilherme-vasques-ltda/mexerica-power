/** The menu bar needs a count and one address, never the words of a question. */
export type PendingQuestionIndicator = {
  count: number
  owner: string
  teamId: string
  sessionId: string
  questionId: string
}

const shortId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9_:.-]{1,200}$/.test(id)

export function parsePendingQuestionIndicator(raw: unknown): PendingQuestionIndicator | null {
  if (raw === null || typeof raw !== 'object') return null
  const { count, owner, teamId, sessionId, questionId } = raw as Record<string, unknown>

  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > 100_000)
    return null
  if (typeof owner !== 'string' || !owner.includes('@') || owner.length > 500) return null
  if (!shortId(teamId) || !shortId(sessionId) || !shortId(questionId)) return null

  return { count, owner, teamId, sessionId, questionId }
}
