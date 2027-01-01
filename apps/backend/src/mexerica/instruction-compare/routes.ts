// Compare before and after: approved cases answered with the previous and the new instructions,
// without saying which is which until the person has chosen on every one.
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { appSessionOnly, assertCanSpend, ownInterviewBot } from '../bot-interview/access'
import { askInterview, canInterview } from '../bot-interview/ask'

import { chosenCases, comparisonOffer, MAX_CASES, MIN_CASES, newTexts, versionTexts } from './offer'
import { drawSide, runComparison } from './run'
import {
  chooseSide,
  claimStopped,
  finishIfChosen,
  insertComparison,
  openComparisonOf,
  readComparison,
  stopComparison,
} from './store'
import { comparisonView } from './view'

import type { ComparisonAsk, Texts } from './run'
import type { ComparisonDoc, Side } from './store'
import type { InterviewBot } from '../bot-interview/ask'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

const PATH = '/conversations/:sessionId/comparisons'
const teamId = z.string().optional()
const revision = z.number().int().positive()
const one = zv('param', z.object({ sessionId: z.string(), id: z.guid() }))
const startBody = zv(
  'json',
  z
    .object({
      id: z.guid(),
      caseIds: z
        .array(z.guid())
        .min(MIN_CASES)
        .max(MAX_CASES)
        .refine((ids) => new Set(ids).size === ids.length),
      beforeRevision: revision,
      afterRevision: revision,
      teamId,
    })
    .strict(),
)
const teamBody = zv('json', z.object({ teamId }).strict())
const choiceBody = zv(
  'json',
  z.object({ caseId: z.guid(), choice: z.enum(['a', 'b', 'tie']), teamId }).strict(),
)

const appSession = appSessionOnly('Sign in to the app to compare instructions')
const switchedOn = createMiddleware<Env>(async (_c, next) => {
  if (!config.mexericaInstructionCompare) throw new AppError(404, 'not_found', 'Not found')
  await next()
})
const notFound = () => new AppError(404, 'not_found', 'Comparison not found')
const busy = () => new AppError(409, 'interview_running', 'Another comparison is still running.')

export type ComparisonRouteDeps = {
  /** The team the request names, once the caller is known to be in it. */
  teamOf: (c: Context<Env>, bodyTeamId?: string) => Promise<string | undefined>
  ask?: ComparisonAsk
  newSide?: () => Side
}

export function createInstructionCompareRoutes({
  teamOf,
  ask = askInterview,
  newSide = drawSide,
}: ComparisonRouteDeps) {
  const app = new Hono<Env>()
  // The runs on this server, so a stop also stops the AI.
  const running = new Map<string, AbortController>()
  const ownBot = (c: Context<Env>, bodyTeamId?: string) => ownInterviewBot(c, teamOf, bodyTeamId)

  async function view(bot: InterviewBot, id: string) {
    const row = await readComparison(bot, id)

    if (!row) throw notFound()

    return { item: comparisonView(row) }
  }

  function run(bot: InterviewBot, row: ComparisonDoc, texts: Texts) {
    const stop = new AbortController()

    running.set(row._id, stop)
    // A failed write leaves the run without a heartbeat; a later read releases it as stopped.
    void runComparison(bot, row, texts, ask, stop)
      .catch(() => {})
      .finally(() => {
        if (running.get(row._id) === stop) running.delete(row._id)
      })
  }

  app.get(PATH, switchedOn, appSession, async (c) => {
    const bot = await ownBot(c)
    const open = await openComparisonOf(bot)

    return c.json({
      supported: canInterview(bot),
      ...(await comparisonOffer(bot)),
      ...(open ? { comparison: comparisonView(open) } : {}),
    })
  })

  app.post(PATH, switchedOn, appSession, startBody, async (c) => {
    const { id, caseIds, beforeRevision, afterRevision, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)
    const before = await readComparison(bot, id)

    if (before) return c.json({ item: comparisonView(before) })
    const revisions = { beforeRevision, afterRevision }
    const texts = await newTexts(bot, revisions)
    const cases = await chosenCases(bot, caseIds)

    await assertCanSpend(bot)
    const now = new Date()
    const opened = await insertComparison({
      _id: id,
      sessionId: bot.sessionId,
      userId: bot.userId,
      teamId: bot.teamId,
      ...revisions,
      status: 'running',
      cases: cases.map((each) => ({ ...each, newSide: newSide(), answers: {} })),
      runId: randomUUID(),
      heartbeatAt: now,
      createdAt: now,
    })

    if (!opened) throw busy()
    if (opened.created) run(bot, opened.row, texts)

    return c.json({ item: comparisonView(opened.row) }, opened.created ? 202 : 200)
  })

  app.get(`${PATH}/:id`, switchedOn, appSession, one, async (c) => {
    const bot = await ownBot(c)

    return c.json(await view(bot, c.req.valid('param').id))
  })

  app.post(`${PATH}/:id/stop`, switchedOn, appSession, one, teamBody, async (c) => {
    const bot = await ownBot(c, c.req.valid('json').teamId)
    const { id } = c.req.valid('param')

    await stopComparison(bot, id)
    const stopped = await view(bot, id)

    running.get(id)?.abort()

    return c.json(stopped)
  })

  app.post(`${PATH}/:id/resume`, switchedOn, appSession, one, teamBody, async (c) => {
    const bot = await ownBot(c, c.req.valid('json').teamId)
    const { id } = c.req.valid('param')
    const row = await readComparison(bot, id)

    if (!row) throw notFound()
    if (row.status !== 'stopped') return c.json({ item: comparisonView(row) })
    const texts = await versionTexts(bot, row)

    await assertCanSpend(bot)
    const claimed = await claimStopped(bot, id, randomUUID())

    // Taken by the same request sent twice, or another comparison of this Bot is running.
    if (!claimed) {
      const now = await view(bot, id)

      if (now.item.status === 'stopped') throw busy()

      return c.json(now)
    }
    run(bot, claimed, texts)

    return c.json({ item: comparisonView(claimed) }, 202)
  })

  app.post(`${PATH}/:id/choices`, switchedOn, appSession, one, choiceBody, async (c) => {
    const { caseId, choice, teamId: team } = c.req.valid('json')
    const bot = await ownBot(c, team)
    const { id } = c.req.valid('param')

    if (!(await chooseSide(bot, id, caseId, choice))) {
      await view(bot, id)
      throw new AppError(409, 'conflict', 'This case cannot be chosen.')
    }
    await finishIfChosen(id)

    return c.json(await view(bot, id))
  })

  return app
}
