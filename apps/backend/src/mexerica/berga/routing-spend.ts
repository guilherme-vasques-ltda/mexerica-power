// What a Bot and the Tasks under it spent this month, as the provider cost frozen on
// each model call. A call with no frozen cost is counted as unmeasured, never estimated.
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage'

import { monthStart } from './routing-policy'

import type { BergaScope } from './routing-policy'

export type BergaSpend = { measuredCostUsd?: number; unmeasuredTurns: number }

const MAX_TASKS = 2_000
const PRICED = { $isNumber: '$providerCostUsd' }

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
          cost: { $sum: { $cond: [PRICED, '$providerCostUsd', 0] } },
          priced: { $sum: { $cond: [PRICED, 1, 0] } },
          unpriced: { $sum: { $cond: [PRICED, 0, 1] } },
        },
      },
    ])
    .toArray()

  return {
    ...(row?.priced ? { measuredCostUsd: Math.round(row.cost * 10_000) / 10_000 } : {}),
    unmeasuredTurns: row?.unpriced ?? 0,
  }
}
