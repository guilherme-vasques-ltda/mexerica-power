import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { validTimeZone } from '../berga/brief-policy'

import { readUsageSpike } from './service'
import { claimNotice, saveSpikeChoice } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const live = { read: readUsageSpike, save: saveSpikeChoice, claim: claimNotice }
const zone = z.object({ timeZone: z.string().min(1).max(64).refine(validTimeZone) })
const choice = z.object({ enabled: z.boolean() }).strict()
const shown = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u) }).strict()

/** The signed-in person's own notice and switch; nobody reads another person's. */
export function createUsageSpikeRoutes(
  deps: typeof live = live,
  on = () => config.mexericaUsageSpike,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!on() || c.get('cliToken') || c.get('agentRun'))
      throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', zv('query', zone), async (c) =>
    c.json(
      await deps.read(
        { userId: c.get('userId'), teamId: c.get('teamId'), teamRole: c.get('teamRole') },
        c.req.valid('query').timeZone,
      ),
    ),
  )
  app.put('/', zv('json', choice), async (c) => {
    const { enabled } = c.req.valid('json')

    if (!(await deps.save(c.get('userId'), { enabled })))
      throw new AppError(404, 'not_found', 'Not found')

    return c.json({ enabled })
  })
  app.post('/shown', zv('json', shown), async (c) =>
    c.json({
      claimed: await deps.claim(c.get('userId'), c.get('teamId'), c.req.valid('json').day),
    }),
  )

  return app
}
