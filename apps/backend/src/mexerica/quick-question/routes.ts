// `/mexerica-quick-question`. An older server answers 404 and the app offers nothing.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import {
  answerQuickQuestion,
  continueQuickQuestion,
  QUICK_ANSWER_CHARS,
  quickQuestionOffer,
} from './service'

import type { MiddlewareHandler } from 'hono'

/** What the server's sign-in check says about the caller; the last three name how they came in. */
type Env = {
  Variables: { userId: string; sessionId?: string; agentRun?: unknown; cliToken?: unknown }
}

const id = z.string().min(1).max(200)
const question = z.string().trim().min(1).max(2000)
const askBody = z
  .object({
    teamId: id,
    id: z.uuid(),
    runtimeId: z.string().min(1).max(500),
    model: id.optional(),
    question,
    locale: z.string().max(35),
    search: z.boolean(),
    previous: z
      .object({ question, answer: z.string().trim().min(1).max(QUICK_ANSWER_CHARS) })
      .strict()
      .optional(),
  })
  .strict()

const continueBody = z
  .object({
    teamId: id,
    id: z.uuid(),
    url: z.url().max(2048),
    continuation: z.string().regex(/^[0-9a-f-]{36}:[1-9]$/),
  })
  .strict()

const live = {
  offer: quickQuestionOffer,
  answer: answerQuickQuestion,
  more: continueQuickQuestion,
}

const invalid = () => new AppError(400, 'invalid_request', 'Invalid quick question request.')

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createQuickQuestionRoutes<E extends Env>(
  signedIn: MiddlewareHandler<E>,
  deps: typeof live = live,
) {
  const app = new Hono<E>()

  app.use('*', signedIn)
  // Only the person: a Bot may hold any other token of theirs, and this spends their AI.
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) => {
    const teamId = id.safeParse(c.req.query('teamId'))

    if (!teamId.success) throw invalid()

    return c.json(await deps.offer({ userId: c.get('userId'), teamId: teamId.data }))
  })
  app.post('/', async (c) => {
    const parsed = askBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()

    return c.json(await deps.answer(c.get('userId'), parsed.data, c.req.raw.signal))
  })
  app.post('/continue', async (c) => {
    const parsed = continueBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()

    return c.json(await deps.more(c.get('userId'), parsed.data))
  })

  return app
}
