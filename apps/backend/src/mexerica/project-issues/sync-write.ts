// One write to an issue: the checks, a fresh read of the issue, then the change.
import { LinearApiError } from '../linear/api'
import { operationClientId } from '../linear/links'

import { COMMENT_QUERY, CREATE_COMMENT_MUTATION } from './comment-queries'
import { once, refused } from './once'
import { UPDATE_ISSUE_MUTATION } from './queries'
import { inScope } from './scope'
import { withSession } from './session'
import { authorize, SyncStop } from './sync-gate'
import { ATTACH_URL_MUTATION, SYNC_ISSUE_QUERY } from './sync-queries'
import { nextState } from './sync-state'
import { taskLinks } from './sync-store'

import type { LinearSession } from './session'
import type { Stage, State, TeamStates } from './sync-state'
import type { StateSeen, TaskLink } from './sync-store'
import type { LinearFetch } from '../linear/api'
import type { LinearVerb } from '../linear/types'
import type { WithId } from 'mongodb'

export type SyncIssue = {
  id: string
  url: string
  state: State
  assignee: { id: string } | null
  project: { id: string } | null
  children: { nodes: { state: { type: string } }[]; pageInfo: { hasNextPage: boolean } }
  team: TeamStates & { id: string; visibility?: string }
}
type Opened = {
  session: LinearSession
  issue: SyncIssue
  viewerId: string
  seen: StateSeen | null | undefined
}

export type Target = { task: WithId<TaskLink>; issueId: string; fetch?: LinearFetch }

/** The same id for the same thing, so asking Linear again never makes a second one. */
export const syncId = (task: TaskLink, what: string, issueId: string) =>
  operationClientId({
    opKey: `${task.teamId}/${task.projectId}/${task.sessionId}`,
    turnKey: issueId,
    callNo: 1,
    argsHash: `${task.generation}/${what}`,
  })

export async function withIssue<T>(
  { task, issueId, fetch }: Target,
  verb: LinearVerb,
  work: (opened: Opened) => Promise<T>,
): Promise<T> {
  const ready = await authorize(task._id, issueId, verb)

  return withSession(ready.account, ready.link.orgId, fetch, async (session) => {
    const { issue, viewer } = await session.read<{
      issue: SyncIssue | null
      viewer: { id: string }
    }>(SYNC_ISSUE_QUERY, { id: issueId })

    if (!issue || !inScope(ready.link.scope, issue) || !session.visible(issue.team))
      throw new SyncStop('closed', 'linear_not_found')

    return work({ session, issue, viewerId: viewer.id, seen: ready.task.seen })
  })
}

/** Moves forward to the stage's state, and takes an unassigned issue when it starts. */
export function moveIssue(target: Target, stage: Stage) {
  return withIssue(target, 'edit', async ({ session, issue, viewerId, seen }) => {
    const known = seen?.issueId === issue.id ? seen : null
    const state = nextState(issue.team, issue.state, stage, known)
    const open = !['completed', 'canceled', 'duplicate'].includes(issue.state.type)
    const assign = stage === 'started' && open && !issue.assignee
    const input = {
      ...(state ? { stateId: state.id } : {}),
      ...(assign ? { assigneeId: viewerId } : {}),
    }

    if (state || assign)
      await session.send(UPDATE_ISSUE_MUTATION, { id: issue.id, input, children: {} })
    const { type, position } = state ?? issue.state

    await taskLinks().updateOne(
      { _id: target.task._id },
      { $set: { seen: { issueId: issue.id, type, position } } },
    )
  })
}

export function attachPull(target: Target, key: string, url: string) {
  return withIssue(target, 'edit', async ({ session }) => {
    const id = syncId(target.task, key, target.issueId)

    await session
      .send(ATTACH_URL_MUTATION, { issueId: target.issueId, url, id })
      .catch((error: unknown) => {
        // Made before, and its answer or our record of it was lost.
        if (!(error instanceof LinearApiError && error.alreadyExists)) throw error
      })
  })
}

const absent = (error: unknown) => (error as { code?: unknown }).code === 'linear_not_found'

export function commentOnce(target: Target, what: string, body: string) {
  return withIssue(target, 'comment', async ({ session }) => {
    const id = syncId(target.task, what, target.issueId)
    const find = () =>
      session
        .read<{ comment: { id: string } | null }>(COMMENT_QUERY, { id })
        .then((data) => data.comment)
        .catch((error: unknown) => {
          if (absent(error)) return null
          throw error
        })

    if (await find()) return
    await once<{ id: string }>(async () => {
      const data = await session.send<{ commentCreate: { comment: { id: string } | null } }>(
        CREATE_COMMENT_MUTATION,
        { input: { id, issueId: target.issueId, body } },
      )

      if (!data.commentCreate.comment) throw refused()

      return data.commentCreate.comment
    }, find)
  })
}
