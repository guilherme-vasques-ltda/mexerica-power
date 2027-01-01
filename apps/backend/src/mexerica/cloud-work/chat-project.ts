import { AppError } from '@/lib/errors'

import { canSeeProject } from '../projects/access'
import { PROJECT_ID } from '../projects/schema'
import { mongoProjectStore } from '../projects/store'

export async function assertCloudChatProject(
  teamId: string | undefined,
  userId: string,
  projectId: unknown,
) {
  if (projectId === undefined) return
  if (!teamId || typeof projectId !== 'string' || !PROJECT_ID.test(projectId))
    throw new AppError(400, 'invalid_request', 'Choose a valid project for Mexerica Cloud')
  const project = await mongoProjectStore.get(teamId, projectId)

  if (!project || !canSeeProject(project, userId))
    throw new AppError(404, 'project_not_found', 'Project not found')
}
