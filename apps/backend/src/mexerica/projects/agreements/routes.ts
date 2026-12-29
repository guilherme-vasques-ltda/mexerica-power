import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { PROJECT_ID } from '../schema'

import { readDeadlineCheck, saveDeadlineCheck } from './service'
import { mongoDecisions } from './store'

import type { DeliverableDeps } from '../deliverables/service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const actor = (c: Context<Env>) => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const path = '/:projectId/decisions/:noteId/delivery-check'
const id = z.string().regex(PROJECT_ID)
const params = zv('param', z.object({ projectId: id, noteId: id }))
const revision = z.number().int().positive().safe()
const ref = z.object({ id, revision }).strict()
const setting = z
  .object({
    decisionVersion: revision,
    expectedId: id.nullable(),
    deliverables: z.tuple([ref, ref]).nullable(),
  })
  .strict()

export function deliveryCheckRoutes(
  deps: DeliverableDeps,
  enabled: () => boolean,
  decisions = mongoDecisions,
) {
  const app = new Hono<Env>()
  const live = { ...deps, decisions }

  app.use(path, async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get(path, params, async (c) => {
    const { projectId, noteId } = c.req.valid('param')

    return c.json(await readDeadlineCheck(live, actor(c), projectId, noteId))
  })
  app.patch(path, params, zv('json', setting), async (c) => {
    const { projectId, noteId } = c.req.valid('param')

    await saveDeadlineCheck(live, actor(c), projectId, noteId, c.req.valid('json'))

    return c.body(null, 204)
  })

  return app
}
