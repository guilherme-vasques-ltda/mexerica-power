import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { botVoiceBadge, savedBotVoice, sentBotVoice } from './bot-voice'

import type { AccountVoices } from './account-voices'
import type { BotVoiceBadge, BotVoice } from './bot-voice'
import type { BotVoiceStore } from './bot-voice-store'
import type { VoiceCapabilities } from './capabilities'
import type { VoiceKeyStore } from './keys'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

export { ownedBot } from '@/mexerica/bot-storage/access'

type Ctx = Context<AuthedEnv>

export type BotVoiceDeps = {
  bots: BotVoiceStore
  store: Pick<VoiceKeyStore, 'list'>
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  /** The maker's own voices, for a provider that reads with them. */
  account?: AccountVoices
}

/** Bots one listing may ask about at once. */
export const BOT_VOICE_IDS_MAX = 50

/**
 * Each Bot's voice, read and changed only on its own path: no other write to the Bot carries it,
 * so an app that predates it cannot erase it. The badge is worked out with the maker's keys and
 * gives nothing else of them away.
 */
export function botVoiceRoutes(offer: () => VoiceCapabilities | undefined, deps: BotVoiceDeps) {
  const app = new Hono<AuthedEnv>()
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
    const reader = choice.mode === 'custom' ? choice.readAloud : null

    if (
      reader &&
      reader.provider !== 'device' &&
      ACCOUNT_VOICE_PROVIDERS.includes(reader.provider) &&
      !(await (deps.account?.(bot.userId, reader.provider) ?? Promise.resolve([]))).some(
        (own) => own.id === reader.voice,
      )
    )
      throw new AppError(422, 'voice_choice_invalid', 'This voice is not in your account')

    await deps.bots.save(bot, choice)

    return c.json(await view(bot, choice, voice))
  })

  return app
}
