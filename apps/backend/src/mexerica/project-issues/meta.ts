// What the board is drawn and edited with, per team in scope, exactly as Linear keeps it.
import { AppError } from '@/lib/errors'

import { openLinked } from './open'
import {
  ALL_TEAMS_QUERY,
  PROJECT_TEAMS_QUERY,
  TEAM_META_QUERY,
  WORKSPACE_LABELS_QUERY,
} from './queries'
import { issueNotFound } from './session'
import { nextCursor } from './shape'

import type { LinkPlace } from './link'
import type { LinearSession } from './session'
import type { Nodes, Page } from './shape'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

export async function teamsOfProject(session: LinearSession, projectId: string) {
  const data = await session.read<{
    project: { teams: Nodes<{ id: string; visibility?: string }> } | null
  }>(PROJECT_TEAMS_QUERY, { id: projectId })

  if (!data.project) throw issueNotFound()

  return data.project.teams.nodes.filter(session.visible).map((team) => team.id)
}

async function teamsInScope(session: LinearSession, scope: IssueScope, after?: string) {
  if (scope.kind === 'team') return { ids: [scope.id], nextCursor: null }
  if (scope.kind === 'project')
    return { ids: await teamsOfProject(session, scope.id), nextCursor: null }
  const data = await session.read<{ teams: Page<{ id: string; visibility?: string }> }>(
    ALL_TEAMS_QUERY,
    {
      after: after ?? null,
    },
  )

  const ids = data.teams.nodes.filter(session.visible).map((team) => team.id)

  return { ids, nextCursor: nextCursor(data.teams) }
}

type TeamMeta = {
  id: string
  key: string
  name: string
  visibility?: string
  states: Nodes<unknown>
  labels: Nodes<unknown>
  members: Nodes<unknown>
  cycles: Nodes<unknown>
}

async function readTeam(session: LinearSession, id: string) {
  const { team } = await session
    .read<{ team: TeamMeta | null }>(TEAM_META_QUERY, { id })
    .catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'linear_not_found') return { team: null }
      throw error
    })

  return team && session.visible(team) ? team : null
}

export async function readMeta(
  owner: Owner,
  place: LinkPlace,
  after: string | undefined,
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    const { ids, nextCursor: next } = await teamsInScope(session, scope, after)
    const workspace = await session.read<{ viewer: unknown; issueLabels: Nodes<unknown> }>(
      WORKSPACE_LABELS_QUERY,
    )
    const teams = []

    for (const id of ids) {
      const team = await readTeam(session, id)

      // A project can name a team this account does not reach; the others still draw the board.
      if (!team && scope.kind !== 'team') continue
      if (!team) throw issueNotFound()
      teams.push({
        id: team.id,
        key: team.key,
        name: team.name,
        states: team.states.nodes,
        labels: [...team.labels.nodes, ...workspace.issueLabels.nodes],
        members: team.members.nodes,
        cycles: team.cycles.nodes,
      })
    }

    return { viewer: workspace.viewer, teams, nextCursor: next }
  })
}
