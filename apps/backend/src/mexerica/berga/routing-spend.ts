// What a Bot and its Tasks spent this month. Only frozen, trusted provider costs
// count as measured, not estimates or unverified runtime-reported amounts. What an account's
// plan paid costs nothing more, so it counts as zero.
import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage'

import { monthStart, recordedTasks } from './routing-policy'

import type { BergaScope } from './routing-policy'

export type BergaSpend = {
  measuredCostUsd?: number
  /** Charged turns with no trusted cost, and finished Tasks that recorded no usage at all.
   * A Task from before runs were recorded only counts by the usage it has. */
  unmeasuredTurns: number
  /** There were more Tasks than are read here, so the sum is not the whole month. */
  incomplete?: true
}

const MAX_TASKS = 2_000
/** A turn records its usage when it ends, a little after the Task reports. */
const USAGE_SETTLES_MS = 2 * 60_000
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
  /** A Task known to have stopped: with no usage recorded, what it spent is unknown. */
  stoppedTask?: string,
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
      { projection: { _id: 0, sessionId: 1, 'taskReport.at': 1 } },
    )
    .limit(MAX_TASKS + 1)
    .toArray()
  const { recorded, plan } = await recordedTasks(
    scope,
    botId,
    tasks.map((task) => task.sessionId),
  )
  // A row that says how it was paid is believed; one that does not follows how its run began.
  const free = {
    $or: [
      { $eq: ['$accountPlan', true] },
      {
        $and: [
          { $eq: [{ $type: '$accountPlan' }, 'missing'] },
          { $eq: [{ $type: '$modelCall' }, 'missing'] },
          { $in: ['$sessionId', plan] },
        ],
      },
    ],
  }
  const [row] = await agentTokenUsage()
    .aggregate<{
      cost: number
      priced: number
      unpriced: number
      sessions: string[]
    }>([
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
          unpriced: { $sum: { $cond: [{ $or: [MEASURED_COST, free] }, 0, 1] } },
          sessions: { $addToSet: '$sessionId' },
        },
      },
    ])
    .toArray()
  const known = new Set([...(row?.sessions ?? []), ...plan])
  const silent = tasks.filter(
    ({ sessionId, taskReport }) =>
      recorded.includes(sessionId) &&
      !known.has(sessionId) &&
      (sessionId === stoppedTask ||
        (taskReport &&
          taskReport.at >= since &&
          now.getTime() - taskReport.at.getTime() > USAGE_SETTLES_MS)),
  )
  const { getActiveAgentRunsForSessions } = await import('@/lib/agent/run-store')
  const runs = await getActiveAgentRunsForSessions(
    silent.map(({ sessionId }) => ({ userId: scope.userId, sessionId })),
  )
  const unrecorded = runs.filter((run) => !run).length

  return {
    ...(row?.priced ? { measuredCostUsd: Math.round(row.cost * 10_000) / 10_000 } : {}),
    unmeasuredTurns: (row?.unpriced ?? 0) + unrecorded,
    ...(tasks.length > MAX_TASKS ? { incomplete: true as const } : {}),
  }
}
