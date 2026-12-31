// The issue a Task follows: the one it already carries, or a new one.
import { agentConversations } from '@/lib/agent/db'

import { once, refused } from './once'
import { teamsOfProject } from './meta'
import { CREATE_ISSUE_MUTATION, ISSUE_QUERY, TEAM_NAME_QUERY } from './queries'
import { inScope } from './scope'
import { withSession } from './session'
import { authorize, SyncStop } from './sync-gate'
import { syncText } from './sync-copy'
import { taskLinks } from './sync-store'
import { issueOfRow, titledByMessage, trabalhoFilter } from './sync-trabalho'
import { syncId } from './sync-write'

import type { Ready } from './sync-gate'
import type { LinearSession } from './session'
import type { RawIssue } from './shape'
import type { IssueScope } from './store'
import type { TaskLink } from './sync-store'
import type { LinearFetch } from '../linear/api'
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { WithId } from 'mongodb'

/** How long a new Task may take to get a title of its own before a fixed one is used. */
export const TITLE_WAIT_MS = 10 * 60_000

/** Automations open Tasks by themselves; an issue for each run would flood Linear. */
const automated = ({ row }: Ready) =>
  Boolean(row.webhookDispatched) || 'trigger' in (row.metadata ?? {})

/** A Task another Task delegated: one request must not become several issues. */
async function delegated({ teamId, parentSessionId }: Ready['row']) {
  if (!parentSessionId) return false
  const parent = await agentConversations().findOne(
    { ...trabalhoFilter, teamId, sessionId: parentSessionId },
    { projection: { _id: 1 } },
  )

  return parent !== null
}

/** The only team a new issue can go to, or null when a person has to choose. */
async function onlyTeam(session: LinearSession, scope: IssueScope) {
  if (scope.kind === 'team') {
    await session.read(TEAM_NAME_QUERY, { id: scope.id })

    return scope.id
  }
  if (scope.kind === 'all') return null
  const teams = await teamsOfProject(session, scope.id)

  return teams.length === 1 ? teams[0]! : null
}

async function save(task: WithId<TaskLink>, set: Partial<TaskLink>) {
  await taskLinks().updateOne(
    { _id: task._id, issueId: null, unlinked: { $ne: true } },
    { $set: set },
  )
}

async function create(task: WithId<TaskLink>, title: string, fetch?: LinearFetch) {
  const ready = await authorize(task._id, null, 'create')
  const { scope, orgId } = ready.link

  return withSession(ready.account, orgId, fetch, async (session) => {
    const teamId = await onlyTeam(session, scope)

    if (!teamId) return null
    const id = syncId(task, 'issue', task.sessionId)
    const find = () =>
      session
        .read<{ issue: RawIssue | null }>(ISSUE_QUERY, { id, children: {} })
        .then((data) => data.issue)
        .catch((error: unknown) => {
          if ((error as { code?: unknown }).code === 'linear_not_found') return null
          throw error
        })
    const made =
      (await find()) ??
      (await once<RawIssue>(async () => {
        const projectId = scope.kind === 'project' ? { projectId: scope.id } : {}
        const data = await session.send<{ issueCreate: { issue: RawIssue | null } }>(
          CREATE_ISSUE_MUTATION,
          { input: { id, teamId, title, ...projectId }, children: {} },
        )

        if (!data.issueCreate.issue) throw refused()

        return data.issueCreate.issue
      }, find))

    if (!inScope(scope, made)) throw new SyncStop('closed', 'linear_not_found')

    return made.id
  })
}

type Wanted = {
  task: WithId<TaskLink>
  ready: Ready
  language: SupportedLanguage
  now: Date
  fetch?: LinearFetch
}

/** No wait of its own: the next look follows how active the Task is. */
const IDLE = null

/** The issue id to follow, or null with how long to wait before looking again. */
export async function issueFor({ task, ready, language, now, fetch }: Wanted) {
  const none = (wait: number | null) => ({ issueId: null, wait })

  if (task.issueId) return { issueId: task.issueId, wait: IDLE }
  if (task.unlinked) return none(IDLE)
  const { row, link, consentAt } = ready
  const carried = issueOfRow(row, link.orgId)

  if (carried) {
    await save(task, { issueId: carried, origin: 'issue' })

    return { issueId: carried, wait: IDLE }
  }
  const older =
    row.createdAt <= consentAt || (link.createSince && row.createdAt <= link.createSince)

  if (!link.sync.createIssue || older || automated(ready) || (await delegated(row)))
    return none(IDLE)
  const waiting = titledByMessage(row) || !row.title.trim()

  if (waiting && now.getTime() - row.createdAt.getTime() < TITLE_WAIT_MS) return none(60_000)
  const title = waiting ? syncText(language, 'title') : row.title
  const issueId = await create(task, title, fetch)

  await save(task, issueId ? { issueId, choose: false } : { choose: true })

  return issueId ? { issueId, wait: IDLE } : none(60 * 60_000)
}
