import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { changeMissedRequestReview, missedRequestReview } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const scopeOf = (c: Context<Env>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })
const patch = z.union([
  z.object({ enabled: z.boolean() }).strict(),
  z
    .object({
      id: z.string().regex(/^[a-f0-9]{64}$/u),
      conversationId: z.string().regex(/^[\w.:-]{1,128}$/u),
      choice: z.enum(['open', 'resume', 'resolved', 'dismissed']),
    })
    .strict(),
])

export function missedRequestRoutes() {
  return new Hono<Env>()
    .get('/', async (c) => c.json(await missedRequestReview(scopeOf(c))))
    .patch('/', zv('json', patch), async (c) =>
      c.json(await changeMissedRequestReview(scopeOf(c), c.req.valid('json'))),
    )
}
