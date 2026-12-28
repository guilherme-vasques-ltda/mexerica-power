import { call } from './client'

import type {
  LinearTeamIssuesPage,
  LinearTeamSummary,
} from '../../shared/types/linear-issue-detail.ts'

function bindingPath(teamId: string, bindingId: string): string {
  return `/teams/${teamId}/linear-workspaces/${encodeURIComponent(bindingId)}`
}

export async function listLinearTeams(
  teamId: string,
  bindingId: string,
): Promise<{ teams: LinearTeamSummary[] }> {
  return call<{ teams: LinearTeamSummary[] }>('GET', `${bindingPath(teamId, bindingId)}/teams`)
}

export async function listLinearTeamIssues(
  teamId: string,
  bindingId: string,
  linearTeamId: string,
  cursor?: string,
): Promise<LinearTeamIssuesPage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''

  return call<LinearTeamIssuesPage>(
    'GET',
    `${bindingPath(teamId, bindingId)}/teams/${encodeURIComponent(linearTeamId)}/issues${query}`,
  )
}
