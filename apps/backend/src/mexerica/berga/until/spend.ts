// The estimated cost of a repeating step: its Task and the threads under it,
// priced as the rest of the product prices usage. Undefined when any of it has no known price.
import { providerCostUsd } from '@/lib/agent/model-pricing'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { MODEL_CALL_COST_SUMS } from '@/lib/agent/usage-aggregation'

import type { ModelCallCostRollup } from '@/lib/agent/token-usage-db'

type Row = ModelCallCostRollup & {
  _id: { modelId: string }
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  cacheWriteTokens: number
}

const total = (field: string) => ({ $sum: { $ifNull: [`$tokens.${field}`, 0] } })

export async function estimatedCost(userId: string, sessionIds: string[]) {
  const rows = await agentTokenUsage()
    .aggregate<Row>([
      { $match: { userId, sessionId: { $in: sessionIds }, kind: 'step_total' } },
      {
        $group: {
          _id: { provider: '$provider', modelId: '$modelId' },
          inputTokens: total('inputTokens'),
          outputTokens: total('outputTokens'),
          cachedInputTokens: total('cachedInputTokens'),
          cacheWriteTokens: total('cacheWriteTokens'),
          ...MODEL_CALL_COST_SUMS,
        },
      },
    ])
    .toArray()
  const costs = rows.map((row) => providerCostUsd({ ...row, modelId: row._id.modelId }))

  return {
    /** What is priced so far: enough to stop at the ceiling even if some of it is not. */
    knownUsd: costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0),
    complete: costs.every((cost) => cost !== undefined),
  }
}

/** Whether the Task recorded any usage since then: an engine that reports none cannot be capped. */
export async function usageSince(userId: string, sessionId: string, since: Date) {
  return (
    (await agentTokenUsage().findOne(
      { userId, sessionId, kind: 'step_total', createdAt: { $gte: since } },
      { projection: { _id: 1 } },
    )) !== null
  )
}
