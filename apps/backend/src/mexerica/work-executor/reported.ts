import { readModelCalls } from '@/lib/agent/model-call-usage'
import { quotaModelTokens } from '@/lib/agent/turn-usage-record'

const used = ({ tokens }: { tokens: object }) =>
  Object.values(tokens).some((count) => typeof count === 'number' && count > 0)

/** The models a connection's quota says spent tokens in a turn. */
export function quotaModels(quota: unknown): string[] {
  return quotaModelTokens(quota)
    .filter(used)
    .map(({ modelId }) => modelId)
}

/** The same models the turn's usage is recorded under, without the picker's fallback. */
export function reportedModels(usage: unknown, quota: unknown): string[] {
  const calls = readModelCalls(usage)

  return calls ? calls.filter(used).map(({ modelId }) => modelId) : quotaModels(quota)
}
