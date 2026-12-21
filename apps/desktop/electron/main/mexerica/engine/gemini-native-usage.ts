export type GeminiPostUsage = Readonly<{
  route: 'google-generate-content'
  id: string
  dispatchedAt: number
  modelId?: string
  outcome: 'completed' | 'incomplete' | 'cancelled' | 'failed'
  inputTokens?: number
  newInputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  toolInputTokens?: number
  totalTokens?: number
}>

const usageFields = [
  ['promptTokenCount', 'inputTokens'],
  ['cachedContentTokenCount', 'cacheReadTokens'],
  ['candidatesTokenCount', 'outputTokens'],
  ['thoughtsTokenCount', 'reasoningTokens'],
  ['toolUsePromptTokenCount', 'toolInputTokens'],
  ['totalTokenCount', 'totalTokens'],
] as const

type Counts = Partial<Record<(typeof usageFields)[number][1] | 'newInputTokens', number>>

export function geminiUsage(metadata: Readonly<Record<string, unknown>> | undefined): Counts {
  const usage: Counts = {}

  for (const [source, field] of usageFields) {
    const count = metadata?.[source]

    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) usage[field] = count
  }
  const { inputTokens, cacheReadTokens } = usage

  if (inputTokens !== undefined && cacheReadTokens !== undefined && inputTokens >= cacheReadTokens)
    usage.newInputTokens = inputTokens - cacheReadTokens

  return usage
}
