// What a Bot and its Tasks spent this month. Only frozen, trusted provider costs
// count as measured, not estimates or unverified runtime-reported amounts.
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage'

import { monthStart } from './routing-policy'

import type { BergaScope } from './routing-policy'

export type BergaSpend = { measuredCostUsd?: number; unmeasuredTurns: number }

const MAX_TASKS = 2_000
const MEASURED_COST = {
  $and: [
    { $isNumber: '$providerCostUsd' },
    { $in: [{ $ifNull: ['$modelCall.route', null] }, [null, 'openai-responses']] },
    { $eq: [{ $ifNull: ['$modelCall.cost', null] }, null] },
  ],
}

export async function spendThisMonth(
  scope: BergaScope,
  botId: string,
  now: Date,
): Promise<BergaSpend> {
  const since = monthStart(now)
  const tasks = await agentConversations()
    .find(
      {
        userId: scope.userId,
        teamId: scope.teamId,
        parentSessionId: botId,
        lastActiveAt: { $gte: since },
      },
      { projection: { _id: 0, sessionId: 1 } },
    )
    .limit(MAX_TASKS)
    .toArray()
  const [row] = await agentTokenUsage()
    .aggregate<{ cost: number; priced: number; unpriced: number }>([
      {
        $match: {
          userId: scope.userId,
          teamId: scope.teamId,
          sessionId: { $in: [botId, ...tasks.map((task) => task.sessionId)] },
          kind: 'step_total',
          createdAt: { $gte: since },
        },
      },
      {
        $group: {
          _id: null,
          cost: { $sum: { $cond: [MEASURED_COST, '$providerCostUsd', 0] } },
          priced: { $sum: { $cond: [MEASURED_COST, 1, 0] } },
          unpriced: { $sum: { $cond: [MEASURED_COST, 0, 1] } },
        },
      },
    ])
    .toArray()

  return {
    ...(row?.priced ? { measuredCostUsd: Math.round(row.cost * 10_000) / 10_000 } : {}),
    unmeasuredTurns: row?.unpriced ?? 0,
  }
}
