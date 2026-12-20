// Who writes a project's deliverables (MEP-1296): the project's own rules, nothing new. Reading
// follows canSeeProject; creating is the notes rule (sees it and is no viewer); changing is the
// author's, or whoever may edit the project.
import { canEditProject, canSeeProject } from '../access'

import type { ProjectDoc } from '../schema'
import type { DeliverableDoc } from './schema'
import type { NuphosTeamRole } from '@/lib/identity/types'

type Viewed = Pick<ProjectDoc, 'visibility' | 'createdBy' | 'memberIds'>

export const canCreateDeliverable = (project: Viewed, userId: string, role: NuphosTeamRole) =>
  canSeeProject(project, userId) && role !== 'VIEWER'

export function canChangeDeliverable(
  project: Viewed,
  deliverable: Pick<DeliverableDoc, 'source'>,
  userId: string,
  role: NuphosTeamRole,
): boolean {
  if (!userId || !canCreateDeliverable(project, userId, role)) return false

  return deliverable.source.userId === userId || canEditProject(project, userId, role)
}
