import { z } from 'zod'

import { isBot } from '@/lib/agent/db/access'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { getLocalActiveAgentRun } from '@/lib/agent/run-admission'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'
import { TASK_STATUSES, taskReportDelivery, taskReports } from '@/lib/agent/task-reports'
import { currentPick } from '@/lib/agent/thread-runtime'
import { getTeamMembers } from '@/lib/identity'
import { projects } from '@/mexerica/projects/store'

import { findBerga } from './identity'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TaskStatus } from '@/lib/agent/task-reports'

type Scope = { userId: string; teamId: string }
type Delivery = ReturnType<typeof taskReportDelivery>
type TowerStatus = TaskStatus | 'working' | 'unknown' | 'attention'
/** Names the page resolves once: who asked for each row and the owner's projects. */
type TowerNames = {
  people?: Map<string, { name: string; avatarUrl?: string }>
  projects?: Map<string, string>
}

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

// The pull requests linked to a row, as its resource links already carry them.
function pullRequests(row: AgentConversation) {
  return (row.linkedResources ?? []).flatMap((link) =>
    link.provider === 'github' && link.kind !== 'issue' && link.number
      ? [
          {
            number: link.number,
            state: link.mergedAt
              ? ('merged' as const)
              : link.state === 'open'
                ? ('open' as const)
                : ('closed' as const),
            url: link.url,
            ...(link.repository ? { repo: link.repository } : {}),
          },
        ]
      : [],
  )
}

async function towerNames(scope: Scope, rows: AgentConversation[]): Promise<TowerNames> {
  const projectIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.userId === scope.userId && row.mexericaProjectId ? [row.mexericaProjectId] : [],
      ),
    ),
  ]
  const [members, named] = await Promise.all([
    rows.length ? getTeamMembers(scope.teamId) : [],
    projectIds.length
      ? projects()
          .find({ _id: { $in: projectIds }, teamId: scope.teamId }, { projection: { name: 1 } })
          .toArray()
      : [],
  ])

  return {
    people: new Map(
      members.map(({ id, name, avatarURL }) => [
        id,
        { name, ...(avatarURL ? { avatarUrl: avatarURL } : {}) },
      ]),
    ),
    projects: new Map(named.map(({ _id, name }) => [_id, name])),
  }
}

export function towerRow(
  row: AgentConversation,
  visible: Map<string, AgentConversation>,
  viewerId: string,
  active: boolean,
  delivery?: Delivery,
  names: TowerNames = {},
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
  const person = names.people?.get(row.userId)
  const projectName = row.mexericaProjectId && names.projects?.get(row.mexericaProjectId)
  const prs = owned ? pullRequests(row) : []

  return {
    sessionId: row.sessionId,
    owned,
    title: row.title,
    source: bot ? ('bot' as const) : ('task' as const),
    ...(parent && parent !== row ? { parentSessionId: parent.sessionId } : {}),
    ...(bot ? { botId: bot.sessionId, botName: bot.title } : {}),
    status,
    ...(question ? { questionId: question.id } : {}),
    ...(person ? { requester: { userId: row.userId, ...person } } : {}),
    ...(owned
      ? {
          ...(projectName ? { project: { id: row.mexericaProjectId!, name: projectName } } : {}),
          ...(prs.length ? { prs } : {}),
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

/** One page of the work the tower lists, newest activity first, before it is shaped. */
export async function towerRows(scope: Scope, cursor?: string, mine = false) {
  const { conversations, parents, nextCursor } = await getConversations(scope.userId, {
    teamId: scope.teamId,
    scope: mine ? 'mine' : 'team',
    archived: 'exclude',
    withParents: true,
    limit: 80,
    cursor,
    // Mexerica (MEP-1574): Berga is another agent; a reserved Bot's work is not on its tower.
    reservedFrom: '',
    hideReservedBots: true,
  })
  const visible = new Map([...conversations, ...parents].map((row) => [row.sessionId, row]))
  const rows = conversations.filter((row) => !isBot(row) && row.metadata?.source !== 'agent.berga')

  return { rows, visible, nextCursor }
}

export async function towerPage(scope: Scope, cursor?: string, mine = false) {
  const { rows, visible, nextCursor } = await towerRows(scope, cursor, mine)
  const ids = rows.flatMap((row) =>
    row.userId === scope.userId && row.taskReport ? [row.taskReport.id] : [],
  )
  const [runs, reports, names] = await Promise.all([
    getActiveAgentRunsForSessions(rows),
    ids.length
      ? taskReports()
          .find(
            { userId: scope.userId, teamId: scope.teamId, _id: { $in: ids } },
            { projection: { deliveredAt: 1, droppedAt: 1, deliveryError: 1 } },
          )
          .toArray()
      : [],
    towerNames(scope, rows),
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
        names,
      ),
    ),
    nextCursor,
  }
}

/** The app can show an existing private reply without creating a chat or exposing it to tools. */
async function chatActivity(scope: Scope) {
  const chat = await findBerga(scope)

  if (!chat) return null
  const { sessionId } = chat
  const local = getLocalActiveAgentRun(scope.userId, sessionId)
  const run = local ?? (await getActiveAgentRunsForSessions([chat]))[0]

  return { sessionId, responding: Boolean(run) }
}

export async function appTowerPage(scope: Scope, cursor?: string) {
  // A missing field means the status could not be read. It does not mean idle.
  const [work, chat] = await Promise.all([
    towerPage(scope, cursor),
    chatActivity(scope).catch(() => undefined),
  ])

  return { ...work, chat }
}
