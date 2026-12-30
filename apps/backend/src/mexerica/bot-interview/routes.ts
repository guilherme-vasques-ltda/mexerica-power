import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { findEmbeddedSecret } from '@/lib/secrets/scan'
import { zv } from '@/lib/validate'

import { withContentRule } from '../agent-prompt/content-rule'
import { isBerga } from '../berga/marker'
import { assertNoSecretInInstructions } from '../instruction-secrets'
import { reserveKeyCheck } from '../voice/key-store'

import { askInterview, canInterview } from './ask'
import {
  ADJUST_SYSTEM,
  adjustPrompt,
  INSTRUCTIONS_CHARS,
  interviewSystem,
  readAdjusted,
  readSuggestedCases,
  SUGGEST_SYSTEM,
  suggestPrompt,
  TEXT_CHARS,
  TITLE_CHARS,
} from './prompts'
import {
  endInterview,
  instructionsHash,
  judgeInterview,
  listInterviews,
  openInterview,
  readInterview,
} from './store'

import type { Asked, InterviewBot } from './ask'
import type { InterviewDoc, InterviewFailure } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

/** The most a person's own AI is asked for interviews in a day (UTC). */
export const INTERVIEWS_PER_DAY = 100
const DAY_MS = 24 * 60 * 60 * 1000
const PATH = '/conversations/:sessionId/interviews'
const teamId = z.string().optional()
const text = z.string().trim().max(TEXT_CHARS)
const one = zv('param', z.object({ sessionId: z.string(), id: z.guid() }))
const startBody = zv(
  'json',
  z
    .object({
      id: z.guid(),
      title: z.string().trim().min(1).max(TITLE_CHARS),
      prompt: text.min(1),
      watch: text,
      teamId,
    })
    .strict(),
)
const suggestBody = zv('json', z.object({ locale: z.string().max(35), teamId }).strict())
const teamBody = zv('json', z.object({ teamId }).strict())
const reviewBody = zv(
  'json',
  z.object({ verdict: z.enum(['passed', 'improve']), note: text.optional(), teamId }).strict(),
)
const adjustBody = zv('json', z.object({ note: text.min(1), teamId }).strict())

const notFound = () => new AppError(404, 'not_found', 'Bot not found')
const unanswered = () =>
  new AppError(409, 'interview_unanswered', 'Only a whole answer can be judged.')
const FAILED: Record<InterviewFailure, string> = {
  unsupported: "This Bot's AI cannot answer without tools, or its computer needs an update.",
  offline: 'The computer that runs this Bot is offline.',
  sign_in: "Sign in to this Bot's AI again.",
  timeout: 'The AI took too long.',
  no_answer: 'The AI gave no usable answer.',
}
const failed = (failure: InterviewFailure) =>
  new AppError(409, `interview_${failure}`, FAILED[failure])

/** Cases and answers are as private as the instructions: only the owner, signed in to the app. */
const appSession = createMiddleware<Env>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to the app to interview a Bot')
  c.header('Cache-Control', 'no-store')
  await next()
})

const view = (row: InterviewDoc, bot: InterviewBot) => ({
  id: row._id,
  title: row.title,
  prompt: row.prompt,
  watch: row.watch,
  status: row.status,
  ...(row.answer === undefined ? {} : { answer: row.answer }),
  ...(row.failure ? { failure: row.failure } : {}),
  ...(row.verdict ? { verdict: row.verdict } : {}),
  ...(row.note ? { note: row.note } : {}),
  /** False once the Bot's instructions are no longer the ones that answered. */
  current: row.instructionsHash === instructionsHash(bot.instructions),
  createdAt: row.createdAt.toISOString(),
})

async function refuseSecrets(...texts: string[]) {
  for (const written of texts)
    if (written && (await findEmbeddedSecret(written)))
      throw new AppError(422, 'secret_not_allowed', 'Use made-up data, without keys or passwords.')
}

function answerOf(asked: Asked): string {
  if ('answer' in asked) return asked.answer
  throw failed(asked.failure)
}

async function spend(bot: InterviewBot) {
  if (!canInterview(bot)) throw failed('unsupported')
  if (!(await reserveKeyCheck(`bot-interview:${bot.userId}`, INTERVIEWS_PER_DAY, DAY_MS)))
    throw new AppError(429, 'interview_limit', 'Too many tests today. Try again tomorrow.')
}

export type InterviewRouteDeps = {
  /** The team the request names, once the caller is known to be in it. */
  teamOf: (c: Context<Env>, bodyTeamId?: string) => Promise<string | undefined>
  ask?: (
    bot: InterviewBot,
    question: { system: string; text: string },
    signal: AbortSignal,
  ) => Promise<Asked>
}

export function createBotInterviewRoutes({ teamOf, ask = askInterview }: InterviewRouteDeps) {
  const app = new Hono<Env>()
  // The cases this server is asking about now, so a cancel also stops the AI.
  const running = new Map<string, AbortController>()

  async function ownBot(c: Context<Env>, bodyTeamId?: string): Promise<InterviewBot> {
    const userId = c.get('userId')
    const team = await teamOf(c, bodyTeamId)
    const bot = await getReadableConversation(c.req.param('sessionId') ?? '', userId, team)

    if (
      !team ||
      !bot?.avatar ||
      bot.teamId !== team ||
      bot.userId !== userId ||
      bot.botTopicOf ||
      isBerga(bot)
    )
      throw notFound()

    return { ...bot, teamId: team }
  }

  async function run(bot: InterviewBot, id: string, prompt: string) {
    const stop = new AbortController()

    running.set(id, stop)
    try {
      const asked = await ask(
        bot,
        {
          system: withContentRule(interviewSystem(bot.title ?? '', bot.instructions ?? '')),
          text: prompt,
        },
        stop.signal,
      ).catch((): Asked => ({ failure: 'no_answer' }))

      await endInterview(
        bot,
        id,
        'answer' in asked
          ? { status: 'answered', answer: asked.answer }
          : { status: 'failed', failure: asked.failure },
      )
    } finally {
      running.delete(id)
    }
  }

  app.get(PATH, appSession, async (c) => {
    const bot = await ownBot(c)
    const items = await listInterviews(bot)

    return c.json({ supported: canInterview(bot), items: items.map((row) => view(row, bot)) })
  })

  app.post(PATH, appSession, startBody, async (c) => {
    const { id, title, prompt, watch, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)
    const before = await readInterview(bot, id)

    if (before) return c.json({ item: view(before, bot) })
    await refuseSecrets(title, prompt, watch)
    await spend(bot)
    const opened = await openInterview({
      _id: id,
      sessionId: bot.sessionId,
      userId: bot.userId,
      teamId: bot.teamId,
      title,
      prompt,
      watch,
      instructionsHash: instructionsHash(bot.instructions),
    })

    if (!opened) throw new AppError(409, 'interview_running', 'Another test is still running.')
    // A failed write leaves the case running; the next read past its time ends it.
    if (opened.created) void run(bot, id, prompt).catch(() => {})

    return c.json({ item: view(opened.row, bot) }, opened.created ? 202 : 200)
  })

  app.post(`${PATH}/suggest`, appSession, suggestBody, async (c) => {
    const { locale, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)

    await spend(bot)
    const question = {
      system: SUGGEST_SYSTEM,
      text: suggestPrompt(bot.title ?? '', bot.instructions ?? '', locale),
    }
    const items = readSuggestedCases(answerOf(await ask(bot, question, c.req.raw.signal)))

    if (items.length === 0) throw failed('no_answer')

    return c.json({ items })
  })

  app.post(`${PATH}/:id/cancel`, appSession, one, teamBody, async (c) => {
    const bot = await ownBot(c, c.req.valid('json').teamId)
    const { id } = c.req.valid('param')
    const row =
      (await endInterview(bot, id, { status: 'cancelled' })) ?? (await readInterview(bot, id))

    if (!row) throw notFound()
    running.get(id)?.abort()

    return c.json({ item: view(row, bot) })
  })

  app.post(`${PATH}/:id/review`, appSession, one, reviewBody, async (c) => {
    const { verdict, note, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)
    const { id } = c.req.valid('param')

    await refuseSecrets(note ?? '')
    const row = await judgeInterview(bot, id, { verdict, note })

    if (!row) throw (await readInterview(bot, id)) ? unanswered() : notFound()

    return c.json({ item: view(row, bot) })
  })

  // Proposes a new text; nothing changes until the person saves it as any other edit.
  app.post(`${PATH}/:id/adjust`, appSession, one, adjustBody, async (c) => {
    const { note, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)
    const { id } = c.req.valid('param')

    await refuseSecrets(note)
    const row = await readInterview(bot, id)

    if (!row) throw notFound()
    if (row.status !== 'answered' || row.answer === undefined) throw unanswered()
    await spend(bot)
    await judgeInterview(bot, id, { verdict: 'improve', note })
    const instructions = bot.instructions ?? ''
    const question = {
      system: ADJUST_SYSTEM,
      text: adjustPrompt(instructions, { ...row, answer: row.answer }, note),
    }
    const proposed = readAdjusted(answerOf(await ask(bot, question, c.req.raw.signal)))

    if (!proposed || proposed.length > INSTRUCTIONS_CHARS) throw failed('no_answer')
    await assertNoSecretInInstructions(proposed)

    return c.json({ instructions, proposed })
  })

  return app
}
