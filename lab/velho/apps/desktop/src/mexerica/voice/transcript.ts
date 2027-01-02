/** The text of a recording as the server gives it; anything else is not its answer. */
export function parseTranscript(value: unknown): { text: string; language: string | null } | null {
  const answer = value as { text?: unknown; language?: unknown } | null

  if (typeof answer?.text !== 'string') return null

  return {
    text: answer.text,
    language: typeof answer.language === 'string' && answer.language ? answer.language : null,
  }
}
