// The address of a project's deliverables page under the Projects area:
// /teams/<team>/projects/<project>/deliverables and .../<deliverable>. A group's link opens the
// same list filtered to its conversations, handed over in memory for that visit.
import { openInApp } from '../../../app/workspace/openInApp'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes'

import { isDeliverableId } from './contract'

export type DeliverablesPageRef = { projectId: string; deliverableId?: string }

export type GroupDeliverablesFilter = {
  teamId: string
  projectId: string
  sessionIds: string[]
  groupName?: string
}

let pendingGroup: GroupDeliverablesFilter | null = null

export const deliverablesFilter = (projectId: string, deliverableId?: string) =>
  deliverableId ? `${projectId}/deliverables/${deliverableId}` : `${projectId}/deliverables`

/** The deliverables page an address under Projects asks for, when its ids are well formed. */
export function deliverablesPageOf(filter: string | undefined): DeliverablesPageRef | null {
  const parts = (filter ?? '').split('/')
  const [projectId, page, deliverableId] = parts

  if (page !== 'deliverables' || !isDeliverableId(projectId) || parts.length > 3) return null
  if (parts.length === 2) return { projectId }

  return isDeliverableId(deliverableId) ? { projectId, deliverableId } : null
}

const hrefOf = (teamId: string, filter: string) =>
  pageLocationForNavigation(emptyNavigation({ kind: 'team', teamId }, 'team.projects', { filter }))
    .href

/** Opens the deliverables list, or one deliverable when `deliverableId` is given. */
export function openDeliverablesPage(teamId: string, projectId: string, deliverableId?: string) {
  pendingGroup = null
  openInApp(hrefOf(teamId, deliverablesFilter(projectId, deliverableId)))
}

/** Opens the project's deliverables list narrowed to the conversations of one group. */
export function openGroupDeliverables(
  teamId: string,
  projectId: string,
  sessionIds: string[],
  groupName?: string,
) {
  pendingGroup = { teamId, projectId, sessionIds, ...(groupName ? { groupName } : {}) }
  openInApp(hrefOf(teamId, deliverablesFilter(projectId)))
}

/** The group filter set just before this page opened, if any. */
export function groupDeliverablesFilter(teamId: string, projectId: string) {
  if (pendingGroup?.teamId !== teamId || pendingGroup.projectId !== projectId) return null

  return pendingGroup
}

/** Stops narrowing the list to a group. */
export function clearGroupDeliverablesFilter() {
  pendingGroup = null
}
