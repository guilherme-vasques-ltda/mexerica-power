// The address of a project's workflows page under the Projects area:
// /teams/<team>/projects/<project>/workflows, optionally followed by the run id.
import { openInApp } from '../../../app/workspace/openInApp.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes.ts'

import { isWorkflowId, isWorkflowProjectId } from './contract.ts'

export type WorkflowsPageRef = { projectId: string; runId?: string }

export function workflowsFilter(projectId: string, runId?: string): string {
  const base = `${projectId}/workflows`

  return isWorkflowId(runId) ? `${base}/${runId}` : base
}

/** The workflows page an address under Projects asks for, when its project id is well formed. */
export function workflowsPageOf(filter: string | undefined): WorkflowsPageRef | null {
  const parts = (filter ?? '').split('/')
  const [projectId, page, runId] = parts

  if (page !== 'workflows' || parts.length > 3 || !isWorkflowProjectId(projectId)) return null
  if (parts.length === 2) return { projectId }

  return isWorkflowId(runId) ? { projectId, runId } : null
}

const hrefOf = (teamId: string, filter: string) =>
  pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter }))
    .href

/** Opens a project's workflows page in the main area. */
export function openWorkflowsPage(teamId: string, projectId: string, runId?: string) {
  openInApp(hrefOf(teamId, workflowsFilter(projectId, runId)))
}
