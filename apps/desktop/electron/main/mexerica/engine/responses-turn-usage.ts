type UsageField =
  | 'inputTokens'
  | 'outputTokens'
  | 'totalTokens'
  | 'cacheReadTokens'
  | 'cacheWriteTokens'
  | 'reasoningTokens'

export type ModelCallUsage = Partial<Record<UsageField, number | null>> & {
  id: string
  modelId?: string
  dispatchedAt: number
  route: string
  outcome: 'completed' | 'incomplete' | 'cancelled' | 'failed'
  newInputTokens?: number
  toolInputTokens?: number
  costInUsdTicks?: number | null
  pricingContext?: 'google-paid-standard-text' | 'xai-text-local-tools-only'
}

export function turnUsage(operations: readonly unknown[]) {
  if (!operations.length) return
  const total = (name: UsageField) => {
    let sum = 0

    for (const operation of operations) {
      if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return
      const value = (operation as Partial<Record<UsageField, unknown>>)[name]

      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return
      sum += value
    }

    return Number.isSafeInteger(sum) ? sum : undefined
  }
  const inputTokens = total('inputTokens')
  const outputTokens = total('outputTokens')
  const totalTokens = total('totalTokens')
  const cacheReadTokens = total('cacheReadTokens')
  const cacheWriteTokens = total('cacheWriteTokens')
  const reasoningTokens = total('reasoningTokens')
  const uncached =
    inputTokens === undefined
      ? undefined
      : inputTokens - (cacheReadTokens ?? 0) - (cacheWriteTokens ?? 0)
  const usage = {
    ...(uncached !== undefined && uncached >= 0 && { inputTokens: uncached }),
    ...(outputTokens !== undefined && { outputTokens }),
    ...(totalTokens !== undefined && { totalTokens }),
    ...(cacheReadTokens !== undefined && { cachedReadTokens: cacheReadTokens }),
    ...(cacheWriteTokens !== undefined && { cachedWriteTokens: cacheWriteTokens }),
    ...(reasoningTokens !== undefined && { thoughtTokens: reasoningTokens }),
  }

  return Object.keys(usage).length ? usage : undefined
}
