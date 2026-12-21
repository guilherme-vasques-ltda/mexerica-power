// The address of a project's workflows page under the Projects area:
// /teams/<team>/projects/<project>/workflows.
import { openInApp } from '../../../app/workspace/openInApp.ts'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes.ts'

import { isWorkflowProjectId } from './contract.ts'

export type WorkflowsPageRef = { projectId: string }

export const workflowsFilter = (projectId: string) => `${projectId}/workflows`

/** The workflows page an address under Projects asks for, when its project id is well formed. */
export function workflowsPageOf(filter: string | undefined): WorkflowsPageRef | null {
  const parts = (filter ?? '').split('/')
  const [projectId, page] = parts

  if (page !== 'workflows' || parts.length !== 2 || !isWorkflowProjectId(projectId)) return null

  return { projectId }
}

const hrefOf = (teamId: string, filter: string) =>
  pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter }))
    .href

/** Opens a project's workflows page in the main area. */
export function openWorkflowsPage(teamId: string, projectId: string) {
  openInApp(hrefOf(teamId, workflowsFilter(projectId)))
}
