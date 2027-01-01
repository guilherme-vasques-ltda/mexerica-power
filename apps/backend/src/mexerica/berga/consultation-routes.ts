// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { zv } from '@/lib/validate'

import { approveConsultation, previewConsultation } from './consultation-approve'
import { LIMITS } from './dispatch-limits'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })
const params = zv('param', z.object({ id: z.string().regex(/^[\w.:-]{1,128}$/u) }))
const index = z
  .number()
  .int()
  .min(0)
  .max(LIMITS.steps - 1)
const draft = z
  .object({
    index,
    linkId: z.guid(),
    channel: z.guid(),
    text: z.string().trim().min(1).max(4000),
    answerBy: z.iso.datetime().transform((at) => new Date(at)),
  })
  .strict()

/** Mounted under Berga's own guard, which only lets a signed-in person through. Off by default. */
export function createConsultationRoutes() {
  const app = new Hono<Env>()
  const path = '/requests/:id/consultation'

  app.post(path, params, zv('json', draft), async (c) => {
    if (!config.mexericaBergaConsultation) return c.notFound()

    return c.json(await previewConsultation(scope(c), c.req.valid('param').id, c.req.valid('json')))
  })
  app.post(
    `${path}/approve`,
    params,
    zv('json', z.object({ index, id: z.guid() }).strict()),
    async (c) => {
      if (!config.mexericaBergaConsultation) return c.notFound()

      return c.json(
        await approveConsultation(scope(c), c.req.valid('param').id, c.req.valid('json')),
      )
    },
  )

  return app
}
