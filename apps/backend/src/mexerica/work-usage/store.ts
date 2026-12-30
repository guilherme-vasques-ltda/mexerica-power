import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { TASK_STATUSES } from '@/lib/agent/task-reports'
import { usageEvents } from '@/mexerica/metering/events'

import { summarizeWorkUsage, workUsageWindow } from './report'

import type { WorkUsageRow, WorkUsageWindow } from './report'

type Scope = { teamId: string; userId: string }
const MAX_RECORDS = 5000
const READ_TIMEOUT = 4000
const ownConversations = ({ teamId, userId }: Scope) =>
  readableConversationScope({ userId, kind: { $ne: 'channel' } }, userId, teamId)

async function readWork(scope: Scope, window: WorkUsageWindow, author: string | undefined) {
  const base = ownConversations(scope)
  const until = new Date(Math.min(window.to.getTime(), window.asOf.getTime()))
  const range = { $gte: window.from, $lt: until }
  const [bots, rows] = await Promise.all([
    agentConversations()
      .find(
        { ...base, avatar: { $type: 'string' }, visualOnlyAvatar: { $ne: true } },
        { projection: { _id: 0, sessionId: 1, title: 1 }, maxTimeMS: READ_TIMEOUT },
      )
      .sort({ title: 1, sessionId: 1 })
      .limit(MAX_RECORDS + 1)
      .toArray(),
    agentConversations()
      .find<WorkUsageRow>(
        {
          ...base,
          'taskReport.status': { $in: TASK_STATUSES },
          'taskReport.at': { $type: 'date', $lt: window.asOf },
          $and: [{ $or: [{ createdAt: range }, { 'taskReport.at': range }] }],
        },
        {
          maxTimeMS: READ_TIMEOUT,
          projection: {
            _id: 0,
            sessionId: 1,
            createdAt: 1,
            parentSessionId: 1,
            projectBotId: 1,
            botTopicOf: 1,
            'taskReport.at': 1,
            'taskReport.status': 1,
            'approvalCards.askedAt': 1,
            'approvalCards.resolvedAt': 1,
            'approvalCards.decision': 1,
          },
        },
      )
      .limit(MAX_RECORDS + 1)
      .toArray(),
  ])

  if (rows.length > MAX_RECORDS || bots.length > MAX_RECORDS)
    return { bots: [], counts: null, permitted: false }
  const botIds = new Set(bots.map(({ sessionId }) => sessionId))
  const permitted = !author || author === 'unknown' || botIds.has(author)

  return {
    bots: bots.map(({ sessionId, title }) => ({ id: sessionId, label: title })),
    counts: permitted ? summarizeWorkUsage(rows, window, botIds, author) : null,
    permitted,
  }
}

export type WorkUsageCost = { knownUsd: number; priced: number; unpriced: number }

/** Agent-tagged usage only, payable by this account. No shared or unassigned charges. */
function readCosts(scope: Scope, window: WorkUsageWindow, visibleBots: string[]) {
  return usageEvents()
    .aggregate<WorkUsageCost>(
      [
        {
          $match: {
            payerUserId: scope.userId,
            teamId: scope.teamId,
            botId: { $in: visibleBots },
            at: { $gte: window.from, $lt: new Date(Math.min(+window.to, +window.asOf)) },
          },
        },
        {
          $group: {
            _id: null,
            knownUsd: { $sum: '$costUsd' },
            priced: { $sum: { $cond: [{ $isNumber: '$costUsd' }, 1, 0] } },
            unpriced: { $sum: { $cond: [{ $isNumber: '$costUsd' }, 0, 1] } },
          },
        },
        { $project: { _id: 0 } },
      ],
      { maxTimeMS: READ_TIMEOUT },
    )
    .next()
}

export async function workUsageReport(
  scope: Scope,
  query: { month: string; zone: string; author?: string },
  asOf: Date,
) {
  const window = workUsageWindow(query.month, query.zone, asOf)
  const { bots, counts, permitted } = await readWork(scope, window, query.author)
  const selected = !query.author ? bots.map((bot) => bot.id) : [query.author]
  const cost =
    permitted && query.author !== 'unknown' && selected.length
      ? await readCosts(scope, window, selected)
      : null

  return { month: query.month, zone: query.zone, asOf: asOf.toISOString(), bots, counts, cost }
}
