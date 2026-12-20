/** What one reply used, as the provider reported it; a number it did not report is left out. */
export type ContextUsageDetail = {
  freshTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  outputTokens?: number
}

export type ContextUsage = {
  model: string
  usedTokens: number
  limitTokens: number
} & ContextUsageDetail

const DETAIL_FIELDS = [
  'freshTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'outputTokens',
] as const

function measuredCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

// Only the active model, its current window and the last reply's counts belong in the conversation status.
export function sanitizeContextUsage(snapshot: Record<string, unknown>) {
  const raw = snapshot.contextUsage

  delete snapshot.contextUsage
  if (
    snapshot.schemaVersion !== 2 ||
    snapshot.state !== 'idle' ||
    snapshot.phase !== 'idle' ||
    !raw ||
    typeof raw !== 'object'
  )
    return

  const reading = raw as Record<string, unknown>
  const { model, usedTokens, limitTokens } = reading

  if (
    typeof model === 'string' &&
    model.trim() &&
    model.length <= 500 &&
    measuredCount(usedTokens) &&
    measuredCount(limitTokens) &&
    limitTokens > 0 &&
    usedTokens <= limitTokens
  ) {
    const detail = Object.fromEntries(
      DETAIL_FIELDS.flatMap((field) =>
        measuredCount(reading[field]) ? [[field, reading[field]]] : [],
      ),
    ) as ContextUsageDetail

    snapshot.contextUsage = { model, usedTokens, limitTokens, ...detail } satisfies ContextUsage
  }
}
