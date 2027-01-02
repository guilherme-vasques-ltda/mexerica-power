import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { fromSignedInApp } from '../owner-typed'
import { canSeeProject } from '../projects/access'
import { PROJECT_ID } from '../projects/schema'
import { mongoProjectStore } from '../projects/store'

import { cloudAvailability } from './availability'
import { cloudBase, createCloudBase, hasCloudBase } from './base'
import { cloudWorkAvailabilityDeps, cloudWorkDeps } from './deps'
import { giveKeys } from './keys'
import { controlProjectCloudWork } from './project-control'
import { projectCloudWork } from './project-status'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { ProjectDoc } from '../projects/schema'
import type { KeysGiven } from './keys'

const live = {
  availability: async (teamId: string, userId: string) => {
    const [availability, base] = await Promise.all([
      cloudAvailability({ teamId, userId }, cloudWorkAvailabilityDeps),
      cloudBase({ teamId, userId }, cloudWorkAvailabilityDeps),
    ])

    if (base) return { ...availability, base }

    return { ...availability, ...((await hasCloudBase(userId)) ? { baseElsewhere: true } : {}) }
  },
  createBase: (teamId: string, userId: string, name: string) =>
    createCloudBase({ teamId, userId }, name, cloudWorkDeps()),
  project: async (
    teamId: string,
    projectId: string,
  ): Promise<Pick<ProjectDoc, 'createdBy' | 'visibility' | 'memberIds'> | null> =>
    mongoProjectStore.get(teamId, projectId),
  work: projectCloudWork,
  control: controlProjectCloudWork,
  giveKeys: (who: Parameters<typeof giveKeys>[0], given: KeysGiven) =>
    giveKeys(who, given, cloudWorkDeps()),
}

const controlParams = z.object({
  projectId: z.string().regex(PROJECT_ID),
  sessionId: z.string().regex(/^[\w-]{1,128}$/u),
  action: z.enum(['sleep', 'resume']),
})

const baseBody = z.object({ name: z.string().trim().min(1).max(200) }).strict()

const base64 = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/)
const keysBody = z
  .object({
    cloudMachineId: z.guid(),
    askedAt: z.iso.datetime(),
    publicKey: base64.max(44),
    items: z
      .array(
        z
          .object({ id: z.string().max(64), updatedAt: z.iso.datetime(), wrapped: base64.max(256) })
          .strict(),
      )
      .min(1)
      .max(1_000),
  })
  .strict()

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
  // The person's own base computer. It is renamed and removed as any computer of theirs.
  routes.post('/base', zv('json', baseBody), async (c) => {
    await deps.createBase(c.get('teamId'), c.get('userId'), c.req.valid('json').name)

    return c.json({ accepted: true }, 202)
  })
  // What a device of the person's wrapped for one cloud computer: the server cannot open it.
  routes.post('/keys', zv('json', keysBody), async (c) => {
    await deps.giveKeys(
      { userId: c.get('userId'), teamId: c.get('teamId'), sessionId: c.get('sessionId') },
      c.req.valid('json'),
    )

    return c.body(null, 204)
  })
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
