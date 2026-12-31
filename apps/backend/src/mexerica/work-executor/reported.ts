import { readModelCalls } from '@/lib/agent/model-call-usage'
import { quotaModelTokens } from '@/lib/agent/turn-usage-record'

import type { ModelSource } from './contract'

const used = ({ tokens }: { tokens: object }) =>
  Object.values(tokens).some((count) => typeof count === 'number' && count > 0)

/** The models a connection's quota says spent tokens in a turn. */
export function quotaModels(quota: unknown): string[] {
  return quotaModelTokens(quota)
    .filter(used)
    .map(({ modelId }) => modelId)
}

/**
 * Routes whose model id the engine reads from the provider's response. Every other report,
 * quota rows included, names the model that was set, so it gets the weaker word.
 */
const RESPONSE_ROUTES = new Set(['anthropic-messages', 'google-generate-content', 'xai-responses'])

/** The same models the turn's usage is recorded under, without the picker's fallback. */
export function reportedModels(
  usage: unknown,
  quota: unknown,
): { models: string[]; source: ModelSource; unconfirmed?: true } {
  const read = readModelCalls(usage)

  if (!read) return { models: quotaModels(quota), source: 'configured' }
  const calls = read.filter(used)
  const models = calls.map(({ modelId }) => modelId)

  // One call whose response named no model leaves the whole turn unconfirmed.
  if (hasUnreadCall(usage, read))
    return { models, source: 'configured', unconfirmed: true as const }
  const responded = calls.every(({ route }) => RESPONSE_ROUTES.has(route))

  return { models, source: responded ? 'responded' : 'configured' }
}

function hasUnreadCall(usage: unknown, read: { id: string }[]) {
  const ids = new Set(read.map(({ id }) => id))
  const { modelCalls } = usage as { modelCalls: ({ id?: string } | null)[] }

  return modelCalls.some((call) => !call?.id || !ids.has(call.id))
}
