import { priceNativeModelCall } from './native-model-pricing'
import { cleanRecord, nativeModelCallRoutes } from './token-usage-db'

import type {
  AgentTokenUsageRecord,
  AgentTokenUsageTokens,
  ModelCallRoute,
  NativeModelCallRoute,
} from './token-usage-db'

type ModelCall = NonNullable<AgentTokenUsageRecord['modelCall']> & {
  modelId: string
  outcome: string
  tokens: AgentTokenUsageTokens
}

export function isNativeModelCall(route: unknown): route is NativeModelCallRoute {
  return nativeModelCallRoutes.some((value) => value === route)
}

function knownRoute(route: unknown): route is ModelCallRoute {
  return route === 'openai-responses' || isNativeModelCall(route)
}

const nativeProviders = {
  'google-generate-content': 'google',
  'xai-responses': 'xai',
  'anthropic-messages': 'anthropic',
  'meta-responses': 'meta',
} as const

export function modelCallProvider(route: unknown): string | undefined {
  return isNativeModelCall(route) ? nativeProviders[route] : undefined
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function modelMatchesRoute(model: string, route: ModelCallRoute) {
  if (route === 'google-generate-content') return model.startsWith('gemini-')
  if (route === 'xai-responses') return model.startsWith('grok-')
  if (route === 'anthropic-messages') return model.startsWith('claude-')
  if (route === 'meta-responses') return model.startsWith('muse-')

  return true
}

function readTokens(call: Record<string, unknown>, route: ModelCallRoute) {
  const observed = {
    inputTokens: call.inputTokens,
    outputTokens: call.outputTokens,
    totalTokens: call.totalTokens,
    cachedInputTokens: call.cacheReadTokens,
    cacheWriteTokens: call.cacheWriteTokens,
    reasoningTokens: call.reasoningTokens,
    ...((route === 'google-generate-content' ||
      route === 'anthropic-messages' ||
      route === 'meta-responses') && {
      newInputTokens: call.newInputTokens,
      toolInputTokens: call.toolInputTokens,
    }),
  }

  return {
    tokens: cleanRecord(
      Object.fromEntries(Object.entries(observed).map(([field, value]) => [field, count(value)])),
    ),
    malformed: Object.values(observed).some((value) => value != null && count(value) === undefined),
  }
}

function readCall(value: unknown): ModelCall | undefined {
  if (!value || typeof value !== 'object') return undefined
  const call = value as Record<string, unknown>
  const { route } = call
  const dispatchedAt = count(call.dispatchedAt)

  if (
    !knownRoute(route) ||
    typeof call.id !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(call.id) ||
    typeof call.modelId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(call.modelId) ||
    !modelMatchesRoute(call.modelId, route) ||
    dispatchedAt === undefined ||
    dispatchedAt > 8.64e15 ||
    typeof call.outcome !== 'string' ||
    !['completed', 'incomplete', 'cancelled', 'failed'].includes(call.outcome)
  )
    return undefined
  const { tokens, malformed } = readTokens(call, route)
  const event = {
    id: call.id,
    route,
    modelId: call.modelId,
    dispatchedAt: new Date(dispatchedAt),
    outcome: call.outcome,
    tokens,
  }
  const cost = isNativeModelCall(route)
    ? priceNativeModelCall({
        ...event,
        route,
        pricingContext: malformed ? undefined : call.pricingContext,
        costInUsdTicks: call.costInUsdTicks,
        cacheWrite5mTokens: call.cacheWrite5mTokens,
        cacheWrite1hTokens: call.cacheWrite1hTokens,
      })
    : undefined

  if (cost) return { ...event, cost }
  if (Object.keys(tokens).length) return event
}

export function readModelCalls(usage: unknown): ModelCall[] | undefined {
  const calls = (usage as { modelCalls?: unknown } | null)?.modelCalls

  if (!Array.isArray(calls)) return undefined
  const known = new Map<string, ModelCall>()
  let supported = false

  for (const value of calls) {
    if (!knownRoute((value as { route?: unknown } | null)?.route)) continue
    supported = true
    const call = readCall(value)

    if (!call) continue
    const key = `${call.route}:${call.id}`

    if (!known.has(key)) known.set(key, call)
  }

  return supported ? [...known.values()] : undefined
}
