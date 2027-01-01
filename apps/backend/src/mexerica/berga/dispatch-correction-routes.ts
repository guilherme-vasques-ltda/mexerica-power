import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import {
  confirmCorrection,
  correctionDestination,
  CORRECTION_MAX_CHARS,
} from './dispatch-corrections'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) => ({ teamId: c.get('teamId'), userId: c.get('userId') })
const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const params = zv('param', z.object({ sessionId: id }))

export function createBergaCorrectionRoutes() {
  const app = new Hono<Env>()

  app.get('/:sessionId', params, async (c) =>
    c.json(await correctionDestination(scope(c), c.req.valid('param').sessionId)),
  )
  app.post(
    '/:sessionId',
    params,
    zv(
      'json',
      z
        .object({
          messageId: id,
          originSessionId: id,
          excerpt: z.string().min(1).max(CORRECTION_MAX_CHARS),
          replaces: z
            .string()
            .regex(/^[0-9a-f]{64}$/u)
            .optional(),
        })
        .strict(),
    ),
    async (c) =>
      c.json(
        await confirmCorrection(scope(c), c.req.valid('param').sessionId, c.req.valid('json')),
      ),
  )

  return app
}
