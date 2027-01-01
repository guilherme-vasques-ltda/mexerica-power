// The Tasks of a project and how their issues are being kept, for whoever may read each Task.
import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { loadLinks } from '@/lib/agent/db/resource-links'
import { AppError } from '@/lib/errors'

import { openLinked } from './open'
import { effectiveIssue, sessionsNaming } from './task-issue'
import { issueFilter, inScope } from './scope'
import { findIssueLink } from './store'
import { consentFor, taskLinks } from './sync-store'
import { VISIBLE_ISSUES_QUERY } from './sync-queries'
import { pullsOf, trabalhoFilter } from './sync-trabalho'

import type { LinkPlace } from './link'
import type { ScopedIssue } from './scope'
import type { ProjectIssueLink } from './store'
import type { TaskLink } from './sync-store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'
import type { AgentConversation } from '@/lib/agent/db'

export type SyncStatus = 'off' | 'ok' | 'pending' | 'failed' | 'choose'

const LIMIT = 200

export async function readableTasks(
  { teamId, projectId }: LinkPlace,
  userId: string,
  only?: string[],
) {
  const rows = await agentConversations()
    .find({
      $and: [
        trabalhoFilter,
        readableConversationScope(
          {
            mexericaProjectId: projectId,
            archivedAt: { $exists: false },
            ...(only ? { sessionId: { $in: only } } : {}),
          },
          userId,
          teamId,
        ),
      ],
    })
    .sort({ lastActiveAt: -1 })
    .limit(LIMIT)
    .toArray()

  await loadLinks(rows)

  return rows
}

/** Which of these issues the person's own reading of Linear shows inside the link. */
async function readableIssues(owner: Owner, place: LinkPlace, ids: string[], fetch?: LinearFetch) {
  const seen = new Set<string>()

  if (ids.length === 0) return seen
  try {
    await openLinked(owner, place, fetch, async (session, scope) => {
      for (let at = 0; at < ids.length; at += 50) {
        const batch = { id: { in: ids.slice(at, at + 50) } }
        const inside = issueFilter(scope, {}, !session.visible(null))
        const { issues } = await session.read<{
          issues: { nodes: (ScopedIssue & { id: string })[] }
        }>(VISIBLE_ISSUES_QUERY, { filter: { and: [batch, inside] } })

        for (const issue of issues.nodes)
          if (inScope(scope, issue) && session.visible(issue.team)) seen.add(issue.id)
      }
    })
  } catch (error) {
    if (!(error instanceof AppError)) throw error
  }

  return seen
}

async function botsOf(teamId: string, rows: AgentConversation[]) {
  const sourceOf = (row: AgentConversation) => row.parentSessionId ?? ''
  const bots = await agentConversations()
    .find(
      { teamId, sessionId: { $in: rows.map(sourceOf) }, avatar: { $type: 'string' } },
      { projection: { sessionId: 1, title: 1 } },
    )
    .toArray()
  const byId = new Map(bots.map((bot) => [bot.sessionId, { id: bot.sessionId, name: bot.title }]))

  return (row: AgentConversation) => byId.get(sourceOf(row)) ?? null
}

function statusOf(
  task: TaskLink | undefined,
  link: ProjectIssueLink | null,
  agreed: boolean,
): SyncStatus {
  if (!task || !link?.sync.enabled || !agreed || task.generation !== link.generation) return 'off'
  if (task.gaveUp) return 'failed'
  if (task.lastError) return 'pending'
  if (task.issueId) return 'ok'
  if (task.choose) return 'choose'

  return task.unlinked || !link.sync.createIssue ? 'off' : 'pending'
}

export async function listTasks(
  owner: Owner,
  place: LinkPlace,
  filter: { issueId?: string; sessionId?: string },
  fetch?: LinearFetch,
) {
  const link = await findIssueLink(place.teamId, place.projectId)
  const orgId = link?.orgId ?? null
  const wanted = filter.issueId
  // Chosen by issue first, so the limit cannot leave the Task out.
  const named = wanted ? await sessionsNaming(place, orgId, wanted) : null
  const { sessionId } = filter
  const only = sessionId ? [sessionId].filter((id) => named?.includes(id) ?? true) : named
  const rows = await readableTasks(place, owner.userId, only ?? undefined)
  const ledger = await taskLinks()
    .find({ ...place, sessionId: { $in: rows.map((row) => row.sessionId) } })
    .toArray()
  const bySession = new Map(ledger.map((task) => [task.sessionId, task]))
  const issueOf = new Map(
    rows.map((row) => [row.sessionId, effectiveIssue(row, bySession.get(row.sessionId), orgId)]),
  )
  const ids = [...new Set([...issueOf.values()].filter((id) => id !== null))]
  const readable = link ? await readableIssues(owner, place, ids, fetch) : new Set<string>()
  const botOf = await botsOf(place.teamId, rows)
  const agreed = new Map<string, boolean>()

  for (const userId of new Set(rows.map((row) => row.userId))) {
    const consent = link && (await consentFor({ ...place, userId }, link.generation))

    agreed.set(userId, Boolean(consent?.allowed))
  }
  const tasks = rows.map((row) => {
    const task = bySession.get(row.sessionId)
    const sync = statusOf(task, link, agreed.get(row.userId) ?? false)
    const on = issueOf.get(row.sessionId)
    const issueId: string | null = on && readable.has(on) ? on : null

    return {
      sessionId: row.sessionId,
      title: row.title,
      own: row.userId === owner.userId,
      status: row.taskReport?.status ?? 'open',
      bot: botOf(row),
      pulls: pullsOf(row).map(({ key, title, url, state, linkedAt }) => ({
        key,
        title,
        url,
        state,
        linkedAt,
      })),
      issueId,
      sync,
      ...(row.taskReport?.status === 'done' && row.taskReport.summary
        ? { report: { summary: row.taskReport.summary, at: row.taskReport.at } }
        : {}),
      ...((sync === 'pending' || sync === 'failed') && task?.lastError
        ? { errorCode: task.lastError }
        : {}),
    }
  })

  return { tasks: wanted ? tasks.filter((task) => [wanted].includes(task.issueId ?? '')) : tasks }
}
