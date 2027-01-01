import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { fromSignedInApp } from '../owner-typed'
import { canSeeProject } from '../projects/access'
import { PROJECT_ID } from '../projects/schema'
import { mongoProjectStore } from '../projects/store'

import { cloudAvailability } from './availability'
import { cloudWorkAvailabilityDeps } from './deps'
import { controlProjectCloudWork } from './project-control'
import { projectCloudWork } from './project-status'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { ProjectDoc } from '../projects/schema'

const live = {
  availability: (teamId: string, userId: string) =>
    cloudAvailability({ teamId, userId }, cloudWorkAvailabilityDeps),
  project: async (
    teamId: string,
    projectId: string,
  ): Promise<Pick<ProjectDoc, 'createdBy' | 'visibility' | 'memberIds'> | null> =>
    mongoProjectStore.get(teamId, projectId),
  work: projectCloudWork,
  control: controlProjectCloudWork,
}

const controlParams = z.object({
  projectId: z.string().regex(PROJECT_ID),
  sessionId: z.string().regex(/^[\w-]{1,128}$/u),
  action: z.enum(['sleep', 'resume']),
})

/** A team member's advisory cloud check and, optionally, their project's cloud computers. */
export function createCloudWorkRoutes(deps = live) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()

  routes.use('*', async (c, next) => {
    if (!fromSignedInApp(c)) throw new AppError(403, 'forbidden', 'Sign in to use Mexerica Cloud')
    await next()
  })

  routes.get(
    '/',
    zv('query', z.object({ projectId: z.string().regex(PROJECT_ID).optional() })),
    async (c) => {
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const { projectId } = c.req.valid('query')

      if (projectId) {
        const project = await deps.project(teamId, projectId)

        if (!project || !canSeeProject(project, userId))
          throw new AppError(404, 'project_not_found', 'Project not found')
      }
      const [availability, work] = await Promise.all([
        deps.availability(teamId, userId),
        projectId ? deps.work({ teamId, userId, projectId }) : [],
      ])

      c.header('Cache-Control', 'private, no-store')

      return c.json({ availability, work, canSend: true })
    },
  )
  routes.post('/:projectId/:sessionId/:action', zv('param', controlParams), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { projectId, sessionId, action } = c.req.valid('param')
    const project = await deps.project(teamId, projectId)

    if (!project || !canSeeProject(project, userId))
      throw new AppError(404, 'project_not_found', 'Project not found')
    await deps.control({ teamId, userId, projectId }, sessionId, action)

    return c.json({ accepted: true }, 202)
  })

  return routes
}
