import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { priceStepOf } from './price-steps'
import { autoCompactionPatch, readAutoCompaction, saveAutoCompaction } from './settings'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

const readQuery = z.object({ model: z.string().max(500).optional() })
const live = { read: readAutoCompaction, save: saveAutoCompaction }

export function createAutoCompactionRoutes(
  administrator: MiddlewareHandler<{ Variables: TeamAuthVariables }>,
  deps: typeof live = live,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('/', administrator, async (c, next) => {
    if (c.get('cliToken') || c.get('agentRun'))
      throw new AppError(403, 'forbidden', 'Only a signed-in person can manage auto-compaction.')
    await next()
  })
  app.get('/', zv('query', readQuery), async (c) => {
    const { model } = c.req.valid('query')
    const priceStep = model ? priceStepOf(model) : undefined

    return c.json({ ...(await deps.read(c.get('teamId'))), ...(priceStep && { priceStep }) })
  })
  app.patch('/', zv('json', autoCompactionPatch), async (c) =>
    c.json(await deps.save(c.get('teamId'), c.req.valid('json'))),
  )

  return app
}
