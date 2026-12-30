// `/mexerica-chat-summary` (MEP-1965). An older server answers 404 and the app shows no button.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import {
  answerExcerpt,
  directExcerptQuestionAvailable,
  excerptAnswerLimit,
} from '../excerpt-question/service'

import { readableSources, summarizeChat } from './service'

import type { MiddlewareHandler } from 'hono'

/** What the server's sign-in check says about the caller; the last three name how they came in. */
type Env = {
  Variables: { userId: string; sessionId?: string; agentRun?: unknown; cliToken?: unknown }
}

const id = z.string().min(1).max(200)
const askBody = z.object({ teamId: id, sessionId: id, locale: z.string().max(35) }).strict()
const source = z.object({ messageId: id, revision: z.string().max(40) }).strict()
const sourcesBody = z
  .object({ teamId: id, sessionId: id, sources: z.array(source).min(1).max(30) })
  .strict()

const excerptBody = askBody
  .extend({
    messageId: id,
    excerpt: z.string().trim().min(1).max(1000),
    question: z.string().trim().min(1).max(600),
    directBotId: id.optional(),
    previous: z
      .object({
        revision: z.number().int().nonnegative(),
        question: z.string().trim().min(1).max(600),
        answer: z.string().trim().min(1).max(excerptAnswerLimit),
      })
      .strict()
      .optional(),
  })
  .refine(({ directBotId, previous }) => directBotId === undefined || previous === undefined)
const directScope = z.object({ teamId: id, sessionId: id, directBotId: id }).strict()
const directQuery = z.union([
  directScope,
  directScope.extend({
    messageId: id,
    revision: z
      .string()
      .regex(/^\d{1,16}$/)
      .transform(Number)
      .pipe(z.int().nonnegative()),
  }),
])

const live = {
  summarize: summarizeChat,
  sources: readableSources,
  excerpt: answerExcerpt,
  directAvailable: directExcerptQuestionAvailable,
}

const invalid = () => new AppError(400, 'invalid_request', 'Invalid summary request.')

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createChatSummaryRoutes<E extends Env>(
  signedIn: MiddlewareHandler<E>,
  deps: Pick<typeof live, 'summarize' | 'sources'> & Partial<typeof live> = live,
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
    const base = { version: 1, excerptQuestion: true }
    const query = c.req.query()

    if (Object.keys(query).length === 0) return c.json(base)
    const parsed = directQuery.safeParse(query)

    if (!parsed.success) throw invalid()
    const { teamId, sessionId, directBotId } = parsed.data
    const post =
      'messageId' in parsed.data
        ? { messageId: parsed.data.messageId, revision: parsed.data.revision }
        : undefined
    const directExcerptQuestion = await (deps.directAvailable ?? directExcerptQuestionAvailable)(
      { userId: c.get('userId'), teamId, sessionId },
      directBotId,
      post,
    )

    return c.json({ ...base, directExcerptQuestion })
  })
  app.post('/', async (c) => {
    const parsed = askBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()
    const { teamId, sessionId, locale } = parsed.data
    const summary = await deps.summarize(
      { userId: c.get('userId'), teamId, sessionId },
      locale,
      c.req.raw.signal,
    )

    return c.json({ version: 1, sessionId, ...summary })
  })
  app.post('/excerpt-question', async (c) => {
    const parsed = excerptBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()
    const { teamId, sessionId, ...request } = parsed.data

    return c.json(
      await (deps.excerpt ?? answerExcerpt)(
        { userId: c.get('userId'), teamId, sessionId },
        request,
        c.req.raw.signal,
      ),
    )
  })
  app.post('/sources', async (c) => {
    const parsed = sourcesBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()
    const { teamId, sessionId, sources } = parsed.data

    return c.json({
      version: 1,
      sessionId,
      messageIds: await deps.sources({ userId: c.get('userId'), teamId, sessionId }, sources),
    })
  })

  return app
}
