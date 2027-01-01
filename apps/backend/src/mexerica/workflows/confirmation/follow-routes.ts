// MEP-2636: one read, by conversation. The projects router it hangs on already refuses Agents.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { MAX_SESSION } from '../policy'

import { followedConfirmations } from './follow'

import type { TeamAuthVariables } from '@/mexerica/projects/route-env'

export function createConfirmationFollowRoutes(now: () => Date, on: () => boolean) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.get(
    '/confirmation-waits/:sessionId',
    zv('param', z.object({ sessionId: z.string().min(1).max(MAX_SESSION) })),
    async (c) => {
      if (!on()) throw new AppError(404, 'not_found', 'Not found')
      const { sessionId } = c.req.valid('param')

      return c.json(
        await followedConfirmations(
          { teamId: c.get('teamId'), userId: c.get('userId'), sessionId },
          now(),
        ),
      )
    },
  )

  return app
}
