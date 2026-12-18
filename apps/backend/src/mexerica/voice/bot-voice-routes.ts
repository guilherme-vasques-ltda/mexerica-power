import { Hono } from 'hono'

import { getReadableConversation } from '@/lib/agent/db'
import { conversationAccess } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { opensAsBot } from '@/mexerica/berga/guard'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { botVoiceBadge, savedBotVoice, sentBotVoice } from './bot-voice'

import type { BotVoiceBadge, BotVoice } from './bot-voice'
import type { BotVoiceStore } from './bot-voice-store'
import type { VoiceCapabilities } from './capabilities'
import type { VoiceKeyStore } from './keys'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

/** A Bot the caller made, and the account that pays for its voice: its maker's. */
export type OwnedBot = { botId: string; teamId: string; userId: string }

export type BotVoiceDeps = {
  bots: BotVoiceStore
  store: Pick<VoiceKeyStore, 'list'>
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
}

/** Bots one listing may ask about at once. */
export const BOT_VOICE_IDS_MAX = 50

/**
 * The Bot settings rule: a Bot is its maker's alone, as in its files and settings. Anyone else,
 * a teammate or another team included, is answered as if the Bot did not exist.
 */
export async function ownedBot(c: Ctx, botId: string): Promise<OwnedBot | null> {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const bot = botId ? await getReadableConversation(botId, userId, teamId) : null

  if (!bot?.teamId || (teamId && bot.teamId !== teamId)) return null
  if (!opensAsBot(c, bot) || conversationAccess(bot, userId) !== 'owner') return null

  return { botId: bot.sessionId, teamId: bot.teamId, userId: bot.userId }
}

/**
 * Each Bot's voice, read and changed only on its own path: no other write to the Bot carries it,
 * so an app that predates it cannot erase it. The badge is worked out with the maker's keys and
 * gives nothing else of them away.
 */
export function botVoiceRoutes(offer: () => VoiceCapabilities | undefined, deps: BotVoiceDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const available = () => {
    const voice = offer()

    if (!voice?.botVoice) throw new AppError(404, 'not_found', 'Bot voice is not available')

    return voice
  }
  const view = async (bot: OwnedBot, choice: BotVoice, voice: VoiceCapabilities) => {
    const badge: BotVoiceBadge = botVoiceBadge(choice, voice, await deps.store.list(bot.userId))

    return { voice: choice, badge }
  }
  const owned = async (c: Ctx) => {
    const bot = await deps.ownedBot(c, c.req.param('botId') ?? '')

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')

    return bot
  }

  app.get('/', async (c) => {
    const voice = available()
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))]

    if (ids.length > BOT_VOICE_IDS_MAX)
      throw new AppError(422, 'invalid_input', `Ask about at most ${BOT_VOICE_IDS_MAX} Bots`)
    const bots = (await Promise.all(ids.map((id) => deps.ownedBot(c, id)))).filter(
      (bot): bot is OwnedBot => bot !== null,
    )
    const saved = await deps.bots.saved(bots.map((bot) => bot.botId))
    const views = await Promise.all(
      bots.map(async (bot) => [
        bot.botId,
        await view(bot, savedBotVoice(saved.get(bot.botId), voice), voice),
      ]),
    )

    return c.json({ bots: Object.fromEntries(views) })
  })
  app.get('/:botId', async (c) => {
    const voice = available()
    const bot = await owned(c)
    const saved = await deps.bots.saved([bot.botId])

    return c.json(await view(bot, savedBotVoice(saved.get(bot.botId), voice), voice))
  })
  app.put('/:botId', async (c) => {
    const voice = available()
    const bot = await owned(c)
    const choice = sentBotVoice(await c.req.json().catch(() => null), voice)

    await deps.bots.save(bot, choice)

    return c.json(await view(bot, choice, voice))
  })

  return app
}
