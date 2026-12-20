import { AppError } from '@/lib/errors'

import { botVoiceBadge, savedBotVoice, sentBotVoice } from './bot-voice'
import { checkReserveVoice } from './reserve-preferences'

import type { BotVoice } from './bot-voice'
import type { BotVoiceDeps } from './bot-voice-routes'
import type { VoiceCapabilities } from './capabilities'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context, Hono } from 'hono'

export function mountLegacyBotVoiceRoutes(
  app: Hono<AuthedEnv>,
  deps: BotVoiceDeps,
  available: () => VoiceCapabilities,
  limit: number,
) {
  const view = async (bot: OwnedBot, choice: BotVoice, voice: VoiceCapabilities) => {
    const badge = botVoiceBadge(choice, voice, await deps.store.list(bot.userId))

    return { voice: choice, badge }
  }
  const owned = async (c: Context<AuthedEnv>) => {
    const bot = await deps.ownedBot(c, c.req.param('botId') ?? '')

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')

    return bot
  }

  app.get('/', async (c) => {
    const voice = available()
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))]

    if (ids.length > limit)
      throw new AppError(422, 'invalid_input', `Ask about at most ${String(limit)} Bots`)
    const bots = (await Promise.all(ids.map((id) => deps.ownedBot(c, id)))).filter(
      (bot): bot is OwnedBot => bot !== null,
    )
    const saved = await deps.bots.saved(
      bots.map((bot) => bot.botId),
      bots,
    )
    const views = await Promise.all(
      bots.map(
        async (bot) =>
          [bot.botId, await view(bot, savedBotVoice(saved.get(bot.botId), voice), voice)] as const,
      ),
    )

    return c.json({ bots: Object.fromEntries(views) })
  })
  app.get('/:botId', async (c) => {
    const voice = available()
    const bot = await owned(c)
    const saved = await deps.bots.saved([bot.botId], [bot])

    return c.json(await view(bot, savedBotVoice(saved.get(bot.botId), voice), voice))
  })
  app.put('/:botId', async (c) => {
    const voice = available()
    const bot = await owned(c)
    const choice = sentBotVoice(await c.req.json().catch(() => null), voice)
    const reader = choice.mode === 'custom' ? choice.readAloud : null

    if (reader && reader.provider !== 'device')
      await checkReserveVoice(deps.account, bot.userId, reader)
    await deps.bots.save(bot, choice)

    return c.json(await view(bot, choice, voice))
  })
}
