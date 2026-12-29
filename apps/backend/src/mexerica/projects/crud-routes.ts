import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { PROJECT_ID, createProjectSchema, updateProjectSchema } from './schema'
import {
  createProject,
  deleteProject,
  listProjects,
  readProject,
  serializeProject,
  updateProject,
} from './service'

import type { TeamAuthVariables } from './route-env'
import type { ProjectActor, ProjectDeps } from './service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))

export function projectCrudRoutes(
  live: ProjectDeps,
  actor: (context: Context<Env>) => ProjectActor,
) {
  const app = new Hono<Env>()

  app.get('/', async (c) => c.json({ projects: await listProjects(live, actor(c)) }))
  app.post('/', zv('json', createProjectSchema), async (c) => {
    const who = actor(c)

    return c.json(serializeProject(await createProject(live, who, c.req.valid('json')), who), 201)
  })
  app.get('/:projectId', project, async (c) => {
    const who = actor(c)

    return c.json(
      serializeProject(
        await readProject(live, who, c.req.valid('param').projectId),
        who,
        live.now(),
      ),
    )
  })
  app.patch('/:projectId', project, zv('json', updateProjectSchema), async (c) => {
    const who = actor(c)
    const saved = await updateProject(
      live,
      who,
      c.req.valid('param').projectId,
      c.req.valid('json'),
    )

    return c.json(serializeProject(saved, who, live.now()))
  })
  app.delete('/:projectId', project, async (c) => {
    await deleteProject(live, actor(c), c.req.valid('param').projectId)

    return c.body(null, 204)
  })

  return app
}
