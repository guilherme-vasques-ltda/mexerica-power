// Changes made with the person's own access, inside the link's scope. New items carry the app's
// UUID as their Linear id, so sending the same request again never makes a second one.
import { AppError } from '@/lib/errors'

import { LinearApiError } from '../linear/api'

import { teamsOfProject } from './meta'
import { openLinked } from './open'
import {
  COMMENT_QUERY,
  CREATE_COMMENT_MUTATION,
  CREATE_ISSUE_MUTATION,
  ISSUE_QUERY,
  PROJECT_NAME_QUERY,
  TEAM_NAME_QUERY,
  UPDATE_ISSUE_MUTATION,
} from './queries'
import { scopedIssue } from './read'
import { inScope } from './scope'
import { issueNotFound } from './session'
import { issueView } from './shape'

import type { CommentInput, CreateInput, PatchInput } from './input'
import type { LinkPlace } from './link'
import type { LinearSession, ProjectSeen, TeamSeen } from './session'
import type { RawIssue } from './shape'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

const outOfScope = () =>
  new AppError(400, 'invalid_request', 'The issue would be outside what this project is linked to')

const refused = () => new AppError(502, 'linear_failed', 'Linear did not make the change')

/** Runs a creation; when it exists already, or no answer says, looks for it by its id. */
async function once<T>(create: () => Promise<T>, find: () => Promise<T | null>): Promise<T> {
  try {
    return await create()
  } catch (error) {
    if (!(error instanceof LinearApiError) || !(error.alreadyExists || error.status >= 500))
      throw error
    const existing = await find().catch((lookup: unknown) => {
      if (lookup instanceof AppError && lookup.code === 'linear_not_found') return null
      if (lookup instanceof LinearApiError) return null
      throw lookup
    })

    if (!existing) throw error

    return existing
  }
}

/** Through the team workspace, an issue only moves to a project it may show. */
async function showable(session: LinearSession, projectId: string | null | undefined) {
  if (!projectId || session.visible(null)) return
  const { project } = await session.read<{ project: ProjectSeen }>(PROJECT_NAME_QUERY, {
    id: projectId,
  })

  if (!session.visibleProject(project)) throw issueNotFound()
}

/** The team a new issue goes to; reading it also proves the account is in the link's organization. */
async function targetTeam(session: LinearSession, scope: IssueScope, input: CreateInput) {
  if (scope.kind === 'project') {
    if (input.projectId && input.projectId !== scope.id) throw outOfScope()
    const teams = await teamsOfProject(session, scope.id)
    const teamId = input.teamId ?? (teams.length === 1 ? teams[0] : undefined)

    if (!teamId || !teams.includes(teamId)) throw outOfScope()

    return teamId
  }
  if (scope.kind === 'team' && input.teamId && input.teamId !== scope.id) throw outOfScope()
  const teamId = scope.kind === 'team' ? scope.id : input.teamId

  if (!teamId) throw new AppError(400, 'invalid_request', 'Choose a team')
  const { team } = await session.read<{ team: TeamSeen }>(TEAM_NAME_QUERY, { id: teamId })

  if (!session.visible(team)) throw issueNotFound()

  return teamId
}

export async function createIssue(
  owner: Owner,
  place: LinkPlace,
  input: CreateInput,
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    const teamId = await targetTeam(session, scope, input)
    const projectId = scope.kind === 'project' ? scope.id : input.projectId

    await showable(session, projectId)
    const issue = await once<RawIssue>(
      async () => {
        const data = await session.send<{ issueCreate: { issue: RawIssue | null } }>(
          CREATE_ISSUE_MUTATION,
          { input: { ...input, teamId, ...(projectId ? { projectId } : {}) } },
        )

        if (!data.issueCreate.issue) throw refused()

        return data.issueCreate.issue
      },
      async () =>
        (await session.read<{ issue: RawIssue | null }>(ISSUE_QUERY, { id: input.id })).issue,
    )

    if (!inScope(scope, issue) || !session.visible(issue.team)) throw issueNotFound()

    return { issue: issueView(issue) }
  })
}

export async function updateIssue(
  owner: Owner,
  place: LinkPlace,
  id: string,
  input: PatchInput,
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    await scopedIssue(session, scope, id)
    if (scope.kind === 'project' && input.projectId !== undefined && input.projectId !== scope.id)
      throw outOfScope()
    await showable(session, input.projectId)
    const data = await session.send<{ issueUpdate: { issue: RawIssue | null } }>(
      UPDATE_ISSUE_MUTATION,
      { id, input },
    )

    if (!data.issueUpdate.issue) throw refused()

    return { issue: issueView(data.issueUpdate.issue) }
  })
}

type Comment = Record<string, unknown> & { issue?: { id: string } | null }

export async function createComment(
  owner: Owner,
  place: LinkPlace,
  issueId: string,
  input: CommentInput,
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    await scopedIssue(session, scope, issueId)
    const comment = await once<Comment>(
      async () => {
        const data = await session.send<{ commentCreate: { comment: Comment | null } }>(
          CREATE_COMMENT_MUTATION,
          { input: { id: input.id, issueId, body: input.body } },
        )

        if (!data.commentCreate.comment) throw refused()

        return data.commentCreate.comment
      },
      async () => {
        const data = await session.send<{ comment: Comment | null }>(COMMENT_QUERY, {
          id: input.id,
        })

        if (data.comment && data.comment.issue?.id !== issueId)
          throw new AppError(409, 'linear_conflict', 'Linear already has an item like this')

        return data.comment
      },
    )
    const { issue: _issue, ...view } = comment

    return { comment: view }
  })
}
