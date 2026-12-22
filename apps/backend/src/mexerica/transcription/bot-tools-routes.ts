// `GET` and `PUT /mexerica-transcription/bots/:botId/tools` (MEP-191 T8): whether the bot may use
// the transcription and the translation tools, chosen by the bot's owner alone. Announced as
// `botTools` in the transcription offer, so an app asks before calling; off, they answer 404 as
// from an older server.
import { z } from 'zod'

import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { opensAsBot } from '@/mexerica/berga/guard'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { readBotTools, saveBotTools } from './bot-tools'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const body = z.object({ transcription: z.boolean(), translation: z.boolean() }).strict()

type Ctx = Context<{ Variables: AuthVariables }>

/** The caller's own bot in a team they still belong to; anything else is a missing bot. */
export async function ownBot(c: Ctx) {
  const userId = c.get('userId')
  const bot = await getConversationBySessionId(c.req.param('botId') ?? '')

  if (
    !bot?.teamId ||
    !opensAsBot(c, bot) ||
    bot.userId !== userId ||
    !(await getTeamMembership(userId, bot.teamId))
  ) {
    throw new AppError(404, 'not_found', 'Bot not found')
  }

  return { botId: bot.sessionId, teamId: bot.teamId, ownerId: userId }
}

export function addBotToolRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  base: string,
  settings: () => MexericaTranscriptionSettings,
  now: () => Date = () => new Date(),
): void {
  const path = `${base}/bots/:botId/tools`
  const available = () => {
    if (!settings().enabled) throw new AppError(404, 'not_found', 'Not found')
  }
  const view = (tools: { transcription: boolean; translation: boolean }) => ({
    tools: { ...tools, translation: tools.translation && Boolean(settings().translation) },
  })

  app.get(path, requireKeyOwner, async (c) => {
    available()
    const bot = await ownBot(c)

    return c.json(view(await readBotTools(bot.botId, bot.ownerId)))
  })

  app.put(path, requireKeyOwner, zv('json', body), async (c) => {
    available()
    const bot = await ownBot(c)

    return c.json(view(await saveBotTools(bot, c.req.valid('json'), now())))
  })
}
