import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { zv } from '@/lib/validate'

import { LIMITS } from './dispatch-store'
import { confirmStepAdjustment, readStepAdjustments } from './step-adjustment'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const params = zv('param', z.object({ id }))
const target = zv(
  'json',
  z
    .object({
      index: z
        .number()
        .int()
        .min(0)
        .max(LIMITS.steps - 1),
      sessionId: id,
    })
    .strict(),
)
const scope = (c: Context<Env>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })

/** Mounted inside the signed-in member routes for Berga. */
export function createStepAdjustmentRoutes() {
  const app = new Hono<Env>()
  const path = '/requests/:id/adjustments'

  app.get(path, params, async (c) => {
    if (!config.mexericaBergaStepAdjustments) return c.notFound()

    return c.json(await readStepAdjustments(scope(c), c.req.valid('param').id))
  })
  app.post(path, params, target, async (c) => {
    if (!config.mexericaBergaStepAdjustments) return c.notFound()

    return c.json(
      await confirmStepAdjustment(scope(c), c.req.valid('param').id, c.req.valid('json')),
    )
  })

  return app
}
