// Each person's groups in a project (MEP-620), under the project routes: only while the operator
// turns them on, only for a project the person sees, and moving work touches nothing else.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { createProjectAgentRoutes } from './agents/routes'
import {
  changeGroup,
  createGroup,
  deleteGroup,
  groupCreateSchema,
  groupPatchSchema,
  place,
  placementSchema,
  readArea,
} from './area'
import { createBotRoutes } from './bot-routes'
import { PROJECT_ID } from './schema'
import { readProject } from './service'
import { createProjectTalkRoutes } from './talk/routes'

import type { OwnsThread } from './area-refs'
import type { TeamAuthVariables } from './route-env'
import type { ProjectDeps } from './service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const group = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), groupId: z.string().regex(PROJECT_ID) }),
)

export function createAreaRoutes(live: ProjectDeps, on: () => boolean, owns: OwnsThread) {
  // A person's own layout: no CLI token either.
  const areaOnly = async (c: Context<Env>, next: () => Promise<void>) => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    if (c.get('cliToken'))
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')
    await next()
  }
  const owner = async (c: Context<Env>, projectId: string) => {
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') }

    await readProject(live, who, projectId)

    return { teamId: who.teamId, userId: who.userId, projectId }
  }
  const app = new Hono<Env>()

  app.route('/', createBotRoutes(live, on))
  app.route('/', createProjectAgentRoutes(on))
  app.route(
    '/',
    createProjectTalkRoutes(() => on() && config.projectTalk),
  )
  app.get('/:projectId/area', areaOnly, project, async (c) =>
    c.json(await readArea(await owner(c, c.req.valid('param').projectId))),
  )
  app.post('/:projectId/area/groups', areaOnly, project, zv('json', groupCreateSchema), async (c) =>
    c.json(
      await createGroup(await owner(c, c.req.valid('param').projectId), c.req.valid('json').name),
      201,
    ),
  )
  app.patch(
    '/:projectId/area/groups/:groupId',
    areaOnly,
    group,
    zv('json', groupPatchSchema),
    async (c) => {
      const { projectId, groupId } = c.req.valid('param')

      return c.json(await changeGroup(await owner(c, projectId), groupId, c.req.valid('json')))
    },
  )
  app.delete('/:projectId/area/groups/:groupId', areaOnly, group, async (c) => {
    const { projectId, groupId } = c.req.valid('param')

    await deleteGroup(await owner(c, projectId), groupId)

    return c.body(null, 204)
  })
  app.put(
    '/:projectId/area/placements',
    areaOnly,
    project,
    zv('json', placementSchema),
    async (c) => {
      const { ref, groupId } = c.req.valid('json')

      await place(await owner(c, c.req.valid('param').projectId), ref, groupId, owns)

      return c.body(null, 204)
    },
  )

  return app
}
