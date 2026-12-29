import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { MAX_EXCERPT } from './match'
import { answerSpecialist, specialistView } from './service'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) => ({ userId: c.get('userId'), teamId: c.get('teamId') })
const segment = z.string().regex(/^[\w.:-]{1,128}$/u)
const locale = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
  .optional()
const session = zv('param', z.object({ sessionId: segment }))
const choice = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/u), botId: segment, locale })
const answer = z.discriminatedUnion('action', [
  choice.extend({ action: z.literal('dismiss') }).strict(),
  choice
    .extend({
      action: z.enum(['continue', 'consult']),
      reviewed: z.string().min(1).max(MAX_EXCERPT),
    })
    .strict(),
])

export function createSpecialistRoutes() {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!config.mexericaBergaAutopilot.specialistEnabled) return c.notFound()
    if (!fromSignedInApp(c) || c.get('previewConversationOwnerUserId'))
      throw new AppError(403, 'berga_sign_in_required', 'Sign in to open Berga.')
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 8192 }))
  app.get('/:sessionId', session, zv('query', z.object({ locale }).strict()), async (c) =>
    c.json(
      await specialistView(
        scope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').locale ?? 'en',
      ),
    ),
  )
  app.post('/:sessionId', session, zv('json', answer), async (c) => {
    const input = c.req.valid('json')

    return c.json(
      await answerSpecialist(scope(c), c.req.valid('param').sessionId, {
        ...input,
        locale: input.locale ?? 'en',
      }),
    )
  })

  return app
}
