// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { recheckCeilings, startOverCeiling } from './dispatch-ceiling'
import { LIMITS } from './dispatch-limits'
import { stopBergaStep } from './dispatch-stop'
import { updateBergaRoutePolicy } from './routing'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })
const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const index = z
  .number()
  .int()
  .min(0)
  .max(LIMITS.steps - 1)
const start = z
  .object({
    index,
    receipt: z.uuid(),
  })
  .strict()

/** Mounted under Berga's own guard, which only lets a signed-in person through. */
export function createCeilingRoutes() {
  const app = new Hono<Env>()

  app.post('/requests/:id/start', zv('param', z.object({ id })), zv('json', start), async (c) =>
    c.json(
      await startOverCeiling(scope(c), {
        requestId: c.req.valid('param').id,
        ...c.req.valid('json'),
      }),
    ),
  )
  app.post(
    '/requests/:id/steps/stop',
    zv('param', z.object({ id })),
    zv('json', z.object({ index }).strict()),
    async (c) =>
      c.json(await stopBergaStep(scope(c), c.req.valid('param').id, c.req.valid('json').index)),
  )
  app.put(
    '/bots/:botId/route',
    zv('param', z.object({ botId: id })),
    zv('json', z.record(z.string(), z.unknown())),
    async (c) => {
      const { botId } = c.req.valid('param')
      const saved = await updateBergaRoutePolicy(scope(c), botId, c.req.valid('json'))

      await recheckCeilings(scope(c), botId)

      return c.json(saved)
    },
  )

  return app
}
