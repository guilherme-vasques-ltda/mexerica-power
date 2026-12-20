import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { autoCompactionPatch, readAutoCompaction, saveAutoCompaction } from './settings'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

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
  app.get('/', async (c) => c.json(await deps.read(c.get('teamId'))))
  app.patch('/', zv('json', autoCompactionPatch), async (c) =>
    c.json(await deps.save(c.get('teamId'), c.req.valid('json'))),
  )

  return app
}
