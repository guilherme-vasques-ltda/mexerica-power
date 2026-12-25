import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { getReadableConversation, updateBotSelf } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { isBerga } from '@/mexerica/berga/marker'

import {
  deleteInstructionVersion,
  getInstructionVersion,
  latestInstructionVersion,
  listInstructionVersions,
} from './store'

import type { InstructionVersionDoc } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

const PATH = '/conversations/:sessionId/instructions/versions'
const revision = z
  .string()
  .regex(/^[1-9]\d{0,8}$/u)
  .transform(Number)
const one = zv('param', z.object({ sessionId: z.string(), revision }))
const restoreBody = z
  .object({ expectedRevision: z.number().int().positive(), teamId: z.string().optional() })
  .strict()

const view = (row: Omit<InstructionVersionDoc, 'instructions'>) => ({
  revision: row.revision,
  source: row.source,
  ...(row.createdAt ? { createdAt: row.createdAt.toISOString() } : {}),
})

/** The versions are as private as the text: only the owner, signed in to the app, has them. */
const appSession = createMiddleware<Env>(async (c, next) => {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to the app to see instruction versions')
  c.header('Cache-Control', 'no-store')
  await next()
})

const notFound = () => new AppError(404, 'not_found', 'Bot not found')

/** `teamOf` is the team the request names, once the caller is known to be in it. */
export function createInstructionVersionRoutes(
  teamOf: (c: Context<Env>, bodyTeamId?: string) => Promise<string | undefined>,
) {
  const app = new Hono<Env>()

  async function ownBot(c: Context<Env>, bodyTeamId?: string) {
    const sessionId = c.req.param('sessionId') ?? ''
    const userId = c.get('userId')
    const teamId = await teamOf(c, bodyTeamId)
    const bot = await getReadableConversation(sessionId, userId, teamId)

    if (!bot?.avatar || bot.userId !== userId || isBerga(bot)) throw notFound()

    return { sessionId, userId, teamId, instructions: bot.instructions ?? '' }
  }

  app.get(PATH, appSession, async (c) => {
    const { sessionId, userId } = await ownBot(c)

    return c.json({ items: (await listInstructionVersions(sessionId, userId)).map(view) })
  })

  app.get(`${PATH}/:revision`, appSession, one, async (c) => {
    const { sessionId, userId } = await ownBot(c)
    const row = await getInstructionVersion(sessionId, userId, c.req.valid('param').revision)

    if (!row) throw notFound()

    return c.json({ item: { ...view(row), instructions: row.instructions } })
  })

  app.delete(`${PATH}/:revision`, appSession, one, async (c) => {
    const { sessionId, userId } = await ownBot(c)
    const done = await deleteInstructionVersion(sessionId, userId, c.req.valid('param').revision)

    if (done === 'not_found') throw notFound()
    if (done === 'in_use')
      throw new AppError(409, 'conflict', 'The version in use cannot be deleted.')

    return c.json({ deleted: true })
  })

  // Saves the older text as a new version, through the same write and checks as any other edit.
  app.post(`${PATH}/:revision/restore`, appSession, one, zv('json', restoreBody), async (c) => {
    const { expectedRevision, teamId: bodyTeamId } = c.req.valid('json')
    const { sessionId, userId, teamId, instructions } = await ownBot(c, bodyTeamId)
    const row = await getInstructionVersion(sessionId, userId, c.req.valid('param').revision)

    if (!row) throw notFound()
    // Asked twice, or already the text in use: there is nothing to save again.
    if (
      row.instructions !== instructions &&
      !(await updateBotSelf(
        sessionId,
        userId,
        teamId,
        { instructions: row.instructions },
        'update_self',
        { source: 'restore', expectedRevision },
      ))
    )
      throw notFound()
    const newest = await latestInstructionVersion(sessionId)

    return c.json({ instructions: row.instructions, revision: newest?.revision ?? row.revision })
  })

  return app
}
