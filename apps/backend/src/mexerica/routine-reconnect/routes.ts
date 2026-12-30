import { z } from 'zod'

import { zv } from '@/lib/validate'

import { decideRoutineReconnect } from './decide'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Hono } from 'hono'

export function registerRoutineReconnect(app: Hono<{ Variables: TeamAuthVariables }>) {
  return app.post(
    '/routine-reconnect/:id',
    zv('param', z.object({ id: z.string().regex(/^[a-f0-9]{24}$/iu) })),
    zv('json', z.object({ recoveryId: z.uuid(), choice: z.enum(['run', 'wait']) }).strict()),
    async (c) => {
      const { recoveryId, choice } = c.req.valid('json')
      const scope = { userId: c.get('userId'), teamId: c.get('teamId') }

      return c.json(
        await decideRoutineReconnect(scope, c.req.valid('param').id, recoveryId, choice),
      )
    },
  )
}
