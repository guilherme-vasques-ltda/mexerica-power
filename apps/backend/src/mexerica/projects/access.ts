// Who sees a project and who may change it (MEP-500). Private is its maker only, and members is
// its maker plus the people listed; an administrator gets no view of either.
import type { ProjectDoc } from './schema'
import type { NuphosTeamRole } from '@/lib/identity/types'

type Viewed = Pick<ProjectDoc, 'visibility' | 'createdBy' | 'memberIds'>

export function canSeeProject(project: Viewed, userId: string): boolean {
  if (project.visibility === 'team') return true
  if (project.createdBy === userId) return true

  return project.visibility === 'members' && project.memberIds.includes(userId)
}

export const canCreateProject = (role: NuphosTeamRole) => role !== 'VIEWER'

export function canEditProject(project: Viewed, userId: string, role: NuphosTeamRole): boolean {
  if (!canSeeProject(project, userId) || role === 'VIEWER') return false

  return project.createdBy === userId || role === 'ADMINISTRATOR'
}
