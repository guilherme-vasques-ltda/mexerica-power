// Opening a project's own Bot (MEP-1974), under the project routes and with the Projects area: only
// the person who made a private project, from the app.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { openProjectBot } from './bot'
import { PROJECT_ID } from './schema'

import type { ProjectDeps } from './service'
import type { TeamAuthVariables } from './route-env'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const opening = zv('json', z.object({ locale: z.string().min(2).max(35).optional() }).strict())

export function createBotRoutes(live: ProjectDeps, on: () => boolean, open = openProjectBot) {
  const app = new Hono<Env>()

  app.post('/:projectId/bot', project, opening, async (c) => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    if (c.get('cliToken'))
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') }

    return c.json(await open(live, who, c.req.valid('param').projectId, c.req.valid('json').locale))
  })

  return app
}
