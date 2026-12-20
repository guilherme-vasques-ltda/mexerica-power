import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'
import { botToolArea, saveBotToolArea } from '@/mexerica/transcription/bot-tools'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { botVoiceBadge, savedBotVoice, sentBotVoice } from './bot-voice'
import {
  areaBotId,
  areaErrorCode,
  areaOf,
  areaRevision,
  invalidArea,
  onlyFields,
  sentArea,
} from './bot-voice-areas'
import { viewVoiceArea } from './bot-voice-store'

import type { AccountVoices } from './account-voices'
import type { BotVoiceBadge, BotVoice } from './bot-voice'
import type { Area, AreaValues, SavedArea } from './bot-voice-areas'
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
  now: () => Date
}

/** Bots one listing may ask about at once. */
export const BOT_VOICE_IDS_MAX = 50

const notFound = () => new AppError(404, 'not_found', 'Bot not found')
const teamOf = (c: Ctx) => {
  const team = c.req.query('teamId')

  if (!team || !isTeamIdShape(team)) throw notFound()

  return team.toLowerCase()
}

export async function scopedVoiceBot(c: Ctx, id: string, ownedBot: BotVoiceDeps['ownedBot']) {
  const team = teamOf(c)
  const bot = id && id.length <= 200 ? await ownedBot(c, id) : null

  return bot && !bot.archived && bot.userId === c.get('userId') && bot.teamId.toLowerCase() === team
    ? bot
    : null
}

const settingsBodyLimit = bodyLimit({
  maxSize: 48 * 1024,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The Bot voice request is too large')
  },
})

const forTools = (bot: OwnedBot) => ({ botId: bot.botId, teamId: bot.teamId, ownerId: bot.userId })

function mountAreaRoutes(
  app: Hono<AuthedEnv>,
  deps: BotVoiceDeps,
  available: () => VoiceCapabilities,
) {
  const offer = (area: Area) => {
    const voice = available()

    if (!voice.botVoiceAreas || (area === 'tools' && !voice.botVoiceAreas.tools))
      throw new AppError(404, 'not_found', 'Bot voice area not found')

    return voice
  }
  const read = async (bot: OwnedBot, area: Area) =>
    area === 'tools'
      ? botToolArea(forTools(bot))
      : viewVoiceArea(await deps.bots.profile(bot), area)
  const target = async (c: Ctx, botId: string) => {
    const bot = await scopedVoiceBot(c, botId, deps.ownedBot)

    if (!bot) throw notFound()

    return bot
  }
  const validate = async (bot: OwnedBot, area: Area, value: AreaValues[Area] | null) => {
    if (area === 'tools' || !value || !('enabled' in value) || !value.enabled) return
    const choice = value.choice

    if (!choice || choice.provider === 'device') return
    const { provider } = choice
    const keys = await deps.store.list(bot.userId)

    if (!keys.some((key) => key.provider === provider && key.status === 'ok'))
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
    if (area === 'readAloud' && ACCOUNT_VOICE_PROVIDERS.includes(provider)) {
      const voices = await (deps.account?.(bot.userId, provider) ?? Promise.resolve([]))

      if (!voices.some((voice) => voice.id === choice.voice))
        throw new AppError(422, 'voice_choice_invalid', 'This voice is not in your account')
    }
  }
  const write = async (
    bot: OwnedBot,
    area: Area,
    value: AreaValues[Area] | null,
    ifRevision: string,
  ): Promise<SavedArea<Area>> => {
    switch (area) {
      case 'tools':
        return saveBotToolArea(
          forTools(bot),
          value as AreaValues['tools'] | null,
          ifRevision,
          deps.now(),
        )
      case 'readAloud':
        return deps.bots.saveArea(bot, area, value as AreaValues['readAloud'] | null, ifRevision)
      case 'live':
        return deps.bots.saveArea(bot, area, value as AreaValues['live'] | null, ifRevision)
    }
  }

  app.get('/settings/:area', async (c) => {
    const area = areaOf(c.req.param('area'))

    offer(area)
    teamOf(c)
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))]

    if (ids.length > BOT_VOICE_IDS_MAX) throw invalidArea()
    const found = await Promise.all(
      ids.map(async (id) => {
        const bot = await scopedVoiceBot(c, areaBotId(id), deps.ownedBot)

        return bot ? [[id, await read(bot, area)] as const] : []
      }),
    )

    return c.json({ bots: Object.fromEntries(found.flat()) })
  })
  app.get('/:botId/settings/:area', async (c) => {
    const area = areaOf(c.req.param('area'))

    offer(area)

    return c.json(await read(await target(c, c.req.param('botId')), area))
  })
  app.patch('/:botId/settings/:area', settingsBodyLimit, async (c) => {
    const area = areaOf(c.req.param('area'))
    const voice = offer(area)
    const bot = await target(c, c.req.param('botId'))
    const body = onlyFields(await c.req.json().catch(() => null), ['value', 'ifRevision'])
    const ifRevision = areaRevision(body.ifRevision)
    const value = sentArea(area, body.value, voice, deps.now())

    await validate(bot, area, value)

    return c.json(await write(await target(c, bot.botId), area, value, ifRevision))
  })
  app.post('/settings/:area/batch', settingsBodyLimit, async (c) => {
    const area = areaOf(c.req.param('area'))
    const voice = offer(area)

    teamOf(c)
    const body = onlyFields(await c.req.json().catch(() => null), ['bots', 'value'])

    if (!Array.isArray(body.bots) || body.bots.length < 1 || body.bots.length > BOT_VOICE_IDS_MAX)
      throw invalidArea()
    const bots = (body.bots as unknown[]).map((item) => {
      const fields = onlyFields(item, ['botId', 'ifRevision'])

      return { botId: areaBotId(fields.botId), ifRevision: areaRevision(fields.ifRevision) }
    })

    if (new Set(bots.map((bot) => bot.botId)).size !== bots.length) throw invalidArea()
    const value = sentArea(area, body.value, voice, deps.now())
    let checked: Promise<void> | undefined
    const results = []

    for (const { botId, ifRevision } of bots) {
      try {
        const bot = await target(c, botId)

        checked ??= validate(bot, area, value)
        await checked
        results.push({
          botId,
          ok: true,
          ...(await write(await target(c, botId), area, value, ifRevision)),
        })
      } catch (error) {
        results.push({ botId, ok: false, code: areaErrorCode(error) })
      }
    }

    return c.json({ results })
  })
}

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
      throw new AppError(
        422,
        'invalid_input',
        `Ask about at most ${String(BOT_VOICE_IDS_MAX)} Bots`,
      )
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
  mountAreaRoutes(app, deps, available)

  return app
}
