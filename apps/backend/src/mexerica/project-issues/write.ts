// Changes to issues, made with the person's own account and held inside the link's scope.
import { AppError } from '@/lib/errors'

import { checkParent } from './hierarchy'
import { teamsOfProject } from './meta'
import { once, refused } from './once'
import { openLinked } from './open'
import {
  CREATE_ISSUE_MUTATION,
  ISSUE_QUERY,
  TEAM_NAME_QUERY,
  UPDATE_ISSUE_MUTATION,
} from './queries'
import { scopedIssue } from './read'
import { childrenFilter, inScope } from './scope'
import { issueNotFound } from './session'
import { issueView } from './shape'

import type { CreateInput, PatchInput } from './input'
import type { LinkPlace } from './link'
import type { LinearSession } from './session'
import type { RawIssue } from './shape'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

const outOfScope = () =>
  new AppError(400, 'invalid_request', 'The issue would be outside what this project is linked to')

const WRITE = { write: true }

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
  await session.read(TEAM_NAME_QUERY, { id: teamId })

  return teamId
}

export async function createIssue(
  owner: Owner,
  place: LinkPlace,
  input: CreateInput,
  fetch?: LinearFetch,
) {
  return openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      const teamId = await targetTeam(session, scope, input)
      const projectId = scope.kind === 'project' ? scope.id : input.projectId
      const children = childrenFilter(session, scope)

      if (input.parentId) await checkParent(session, scope, input.parentId)
      const issue = await once<RawIssue>(
        async () => {
          const data = await session.send<{ issueCreate: { issue: RawIssue | null } }>(
            CREATE_ISSUE_MUTATION,
            { input: { ...input, teamId, ...(projectId ? { projectId } : {}) }, children },
          )

          if (!data.issueCreate.issue) throw refused()

          return data.issueCreate.issue
        },
        async () =>
          (await session.read<{ issue: RawIssue | null }>(ISSUE_QUERY, { id: input.id, children }))
            .issue,
      )

      if (!inScope(scope, issue)) throw issueNotFound()

      return { issue: issueView(session, scope, issue) }
    },
    WRITE,
  )
}

export async function updateIssue(
  owner: Owner,
  place: LinkPlace,
  id: string,
  input: PatchInput,
  fetch?: LinearFetch,
) {
  return openLinked(
    owner,
    place,
    fetch,
    async (session, scope) => {
      await scopedIssue(session, scope, id)
      if (scope.kind === 'project' && input.projectId !== undefined && input.projectId !== scope.id)
        throw outOfScope()
      if (input.parentId) await checkParent(session, scope, input.parentId, id)
      const data = await session.send<{ issueUpdate: { issue: RawIssue | null } }>(
        UPDATE_ISSUE_MUTATION,
        { id, input, children: childrenFilter(session, scope) },
      )

      if (!data.issueUpdate.issue) throw refused()

      return { issue: issueView(session, scope, data.issueUpdate.issue) }
    },
    WRITE,
  )
}
