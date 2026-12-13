export type ContextUsage = { model: string; usedTokens: number; limitTokens: number }

function measuredCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

// Only the active model and its current window belong in the conversation status.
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

  const { model, usedTokens, limitTokens } = raw as Record<string, unknown>

  if (
    typeof model === 'string' &&
    model.trim() &&
    model.length <= 500 &&
    measuredCount(usedTokens) &&
    measuredCount(limitTokens) &&
    limitTokens > 0 &&
    usedTokens <= limitTokens
  )
    snapshot.contextUsage = { model, usedTokens, limitTokens } satisfies ContextUsage
}
