import { z } from 'zod'

import { isBot } from '@/lib/agent/db/access'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'
import { TASK_STATUSES, taskReportDelivery, taskReports } from '@/lib/agent/task-reports'
import { currentPick } from '@/lib/agent/thread-runtime'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TaskStatus } from '@/lib/agent/task-reports'

type Scope = { userId: string; teamId: string }
type Delivery = ReturnType<typeof taskReportDelivery>
type TowerStatus = TaskStatus | 'working' | 'unknown' | 'attention'

export const towerCursor = z
  .string()
  .max(64)
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z_[a-f0-9]{24}$/u)
  .refine((value) => Number.isFinite(Date.parse(value.slice(0, 24))))
/** What `berga_tower` reads: a page of the tower, optionally one status only. */
export const towerQuery = z
  .object({
    label: z.string().max(200).optional(),
    cursor: towerCursor.optional(),
    status: z.enum([...TASK_STATUSES, 'working', 'attention', 'unknown']).optional(),
  })
  .strict()

// Only follow links present in this viewer's listing. An inaccessible or archived parent
// cuts the chain, even if a child's stored parentSessionId says more.
function specialist(row: AgentConversation, visible: Map<string, AgentConversation>) {
  const seen = new Set([row.sessionId])
  let parentId = row.parentSessionId

  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = visible.get(parentId)

    if (!parent || isBot(parent)) return parent
    parentId = parent.parentSessionId
  }
}

export function towerRow(
  row: AgentConversation,
  visible: Map<string, AgentConversation>,
  viewerId: string,
  active: boolean,
  delivery?: Delivery,
) {
  const owned = row.userId === viewerId
  const bot = specialist(row, visible)
  const parent = row.parentSessionId && visible.get(row.parentSessionId)
  const question = owned
    ? attentionInputRequests(row).find(
        (q) => !q.snoozedUntil || q.snoozedUntil.getTime() <= Date.now(),
      )
    : undefined
  const report = row.taskReport
  const activity: TowerStatus = active ? 'working' : (report?.status ?? 'unknown')
  const status: TowerStatus = question ? 'attention' : activity

  return {
    sessionId: row.sessionId,
    owned,
    title: row.title,
    source: bot ? ('bot' as const) : ('task' as const),
    ...(parent && parent !== row ? { parentSessionId: parent.sessionId } : {}),
    ...(bot ? { botId: bot.sessionId, botName: bot.title } : {}),
    status,
    ...(question ? { questionId: question.id } : {}),
    ...(owned
      ? {
          runtime: row.runtimeLabel,
          provider: row.agentRuntime,
          model: currentPick(row).model,
          ...(report
            ? {
                summary: report.summary.slice(0, 500),
                reportedAt: report.at.toISOString(),
                reportDelivery: delivery,
              }
            : {}),
        }
      : {}),
    updatedAt: row.lastActiveAt.toISOString(),
  }
}

export async function towerPage(scope: Scope, cursor?: string, mine = false) {
  const { conversations, parents, nextCursor } = await getConversations(scope.userId, {
    teamId: scope.teamId,
    scope: mine ? 'mine' : 'team',
    archived: 'exclude',
    withParents: true,
    limit: 80,
    cursor,
  })
  const visible = new Map([...conversations, ...parents].map((row) => [row.sessionId, row]))
  const rows = conversations.filter((row) => !isBot(row) && row.metadata?.source !== 'agent.berga')
  const ids = rows.flatMap((row) =>
    row.userId === scope.userId && row.taskReport ? [row.taskReport.id] : [],
  )
  const [runs, reports] = await Promise.all([
    getActiveAgentRunsForSessions(rows),
    ids.length
      ? taskReports()
          .find(
            { userId: scope.userId, teamId: scope.teamId, _id: { $in: ids } },
            { projection: { deliveredAt: 1, droppedAt: 1, deliveryError: 1 } },
          )
          .toArray()
      : [],
  ])
  const deliveries = new Map<string, Delivery>(
    reports.map((report) => [report._id, taskReportDelivery(report)] as const),
  )

  return {
    items: rows.map((row, i) =>
      towerRow(
        row,
        visible,
        scope.userId,
        Boolean(runs[i]),
        row.taskReport && deliveries.get(row.taskReport.id),
      ),
    ),
    nextCursor,
  }
}
