// The signed-in person's deletion of their own archived Bot (MEP-1606), announced as
// `botDeletion` on /agent/mexerica-storage/capabilities; an old server answers 404.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { json, parsed, personOnly } from '../bot-storage/http'

import {
  confirmBotDeletion,
  listBotDeletions,
  previewBotDeletion,
  publicBotDeletion,
} from './request'
import { runBotDeletion } from './run'

import type { BotStorageContext } from '../bot-storage/files'
import type { BotOwner } from './request'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }

const confirmBody = z.object({ name: z.string().min(1).max(1024) }).strict()

/** The person and the team they are looking at; membership is checked here and again at the end. */
async function ownerOf(c: Context<Env>): Promise<BotOwner> {
  personOnly(c)
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(404, 'not_found', 'Bot not found')

  return { teamId, userId: c.get('userId') }
}

export function registerBotDeletionRoutes(app: Hono<Env>, ready: () => BotStorageContext) {
  app.get('/mexerica-bot-deletions', async (c) => {
    ready()

    return c.json({ deletions: await listBotDeletions(await ownerOf(c)) })
  })

  app.get('/bots/:sessionId/mexerica-deletion', async (c) => {
    ready()

    return c.json(await previewBotDeletion(await ownerOf(c), c.req.param('sessionId')))
  })

  app.post('/bots/:sessionId/mexerica-deletion', async (c) => {
    const context = ready()
    const owner = await ownerOf(c)
    const { name } = parsed(confirmBody, await json(c))
    const deletion = await confirmBotDeletion(owner, c.req.param('sessionId'), name)

    // The answer does not wait for the bytes; the sweep takes over if this server stops.
    void runBotDeletion({ context }, deletion._id).catch((error: unknown) => {
      logError('mexerica.bot_deletion.start_failed', error, { session_id: deletion._id })
    })

    return c.json({ deletion: publicBotDeletion(deletion) }, 202)
  })
}
