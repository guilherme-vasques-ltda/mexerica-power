// What the requests of a project Wiki spend, and the stop when a day has no room for the next one.

/** The next request does not fit in what the updates of a day may spend. */
export class DayFull extends Error {}

/** What the AI says a request spent, when it says so. */
export function usageTokens(usage: unknown): number | undefined {
  const { totalTokens, inputTokens, outputTokens } = (usage ?? {}) as Record<string, unknown>
  const count = (value: unknown) => (typeof value === 'number' && value >= 0 ? value : undefined)
  const input = count(inputTokens)
  const output = count(outputTokens)

  return count(totalTokens) ?? (input === undefined ? output : input + (output ?? 0))
}

/**
 * For an AI that does not say what it spent, and for a request before it is sent. Claude takes 2.2 to
 * 2.5 characters a token on these requests in Portuguese, so two errs on the high side.
 */
export const estimateTokens = (...texts: string[]) =>
  Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / 2)
