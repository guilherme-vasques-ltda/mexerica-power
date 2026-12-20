import { cleanRecord } from './token-usage-db'

import type { AgentTokenUsageRecord, AgentTokenUsageTokens } from './token-usage-db'

type ModelCall = NonNullable<AgentTokenUsageRecord['modelCall']> & {
  modelId: string
  outcome: string
  tokens: AgentTokenUsageTokens
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function readCall(value: unknown): ModelCall | undefined {
  if (!value || typeof value !== 'object') return undefined
  const call = value as Record<string, unknown>
  const dispatchedAt = count(call.dispatchedAt)

  if (
    call.route !== 'openai-responses' ||
    typeof call.id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(call.id) ||
    typeof call.modelId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(call.modelId) ||
    dispatchedAt === undefined ||
    dispatchedAt > 8.64e15 ||
    typeof call.outcome !== 'string' ||
    !['completed', 'incomplete', 'cancelled', 'failed'].includes(call.outcome)
  )
    return undefined

  const tokens = cleanRecord({
    inputTokens: count(call.inputTokens),
    outputTokens: count(call.outputTokens),
    totalTokens: count(call.totalTokens),
    cachedInputTokens: count(call.cacheReadTokens),
    cacheWriteTokens: count(call.cacheWriteTokens),
    reasoningTokens: count(call.reasoningTokens),
  })

  if (!Object.keys(tokens).length) return undefined

  return {
    id: call.id,
    route: call.route,
    modelId: call.modelId,
    dispatchedAt: new Date(dispatchedAt),
    outcome: call.outcome,
    tokens,
  }
}

export function readModelCalls(usage: unknown): ModelCall[] | undefined {
  const calls = (usage as { modelCalls?: unknown } | null)?.modelCalls

  if (!Array.isArray(calls)) return undefined
  const known = new Map<string, ModelCall>()
  let supported = false

  for (const value of calls) {
    if ((value as { route?: unknown } | null)?.route !== 'openai-responses') continue
    supported = true
    const call = readCall(value)

    if (call && !known.has(call.id)) known.set(call.id, call)
  }

  return supported ? [...known.values()] : undefined
}
