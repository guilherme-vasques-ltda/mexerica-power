// Kept answers, mounted at /teams/:teamId/mexerica-saved-answers. Only a person signed in to the
// app reaches them: never an agent, a run or a command-line token.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { fromSignedInApp } from '@/mexerica/owner-typed'

import { keepableQuestion } from './question'
import { changeAnswer, deleteAnswer, keepAnswer, listAnswers } from './service'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const id = z.string().min(1).max(256)
const where = {
  scope: z.enum(['agent', 'project', 'team']),
  projectId: id.optional(),
  agentSessionId: id.optional(),
}
const keep = z.object({ requestId: id, ...where }).strict()
const change = z
  .object({
    version: z.number().int().positive(),
    answer: z
      .object({
        choices: z.array(z.string().max(300)).max(8).optional(),
        text: z.string().trim().min(1).max(280).optional(),
      })
      .strict()
      .optional(),
    where: z.object(where).strict().optional(),
  })
  .strict()
  .refine((body) => body.answer || body.where, 'Change the answer or where it applies')
const filter = z.object({ ...where, scope: where.scope.optional() }).strict()
const answerId = zv('param', z.object({ id }))
const person = (c: Context<Env>) => ({ teamId: c.get('teamId'), userId: c.get('userId') })

export function createSavedAnswerRoutes() {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!config.mexericaSavedAnswers) throw new AppError(404, 'not_found', 'Not found')
    if (!fromSignedInApp(c))
      throw new AppError(403, 'forbidden', 'Saved answers are managed by people, in the app')
    await next()
  })
  app.get('/capabilities', (c) => c.json({ savedAnswers: 1 }))
  app.get('/', zv('query', filter), async (c) =>
    c.json(await listAnswers(person(c), c.req.valid('query'))),
  )
  app.get('/question/:requestId', zv('param', z.object({ requestId: id })), async (c) =>
    c.json(await keepableQuestion(person(c), c.req.valid('param').requestId)),
  )
  app.post('/', zv('json', keep), async (c) => {
    const { requestId, ...into } = c.req.valid('json')

    return c.json(await keepAnswer(person(c), requestId, into), 201)
  })
  app.patch('/:id', answerId, zv('json', change), async (c) =>
    c.json(await changeAnswer(person(c), c.req.valid('param').id, c.req.valid('json'))),
  )
  app.delete('/:id', answerId, async (c) => {
    await deleteAnswer(person(c), c.req.valid('param').id)

    return c.body(null, 204)
  })

  return app
}
