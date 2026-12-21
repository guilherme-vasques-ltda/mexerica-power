import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { saveResponseStyle } from './store'
import { responseStylePatch } from './style'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

const live = { save: saveResponseStyle }

/** `editor` runs for whoever may manage team instructions; only a signed-in person edits. */
export function createResponseStyleRoutes(
  editor: MiddlewareHandler<{ Variables: TeamAuthVariables }>,
  deps: typeof live = live,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.patch(
    '/',
    editor,
    async (c, next) => {
      if (c.get('cliToken') || c.get('agentRun'))
        throw new AppError(403, 'forbidden', 'Only a signed-in person can edit the response style.')
      await next()
    },
    zv('json', responseStylePatch),
    async (c) => c.json(await deps.save(c.get('teamId'), c.req.valid('json'))),
  )

  return app
}
