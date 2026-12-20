import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'
import { botToolArea, saveBotToolArea } from '@/mexerica/transcription/bot-tools'

import {
  areaBotId,
  areaErrorCode,
  areaOf,
  areaRevision,
  invalidArea,
  legacyArea,
  onlyFields,
  sentArea,
} from './bot-voice-areas'
import { mountLegacyBotVoiceRoutes } from './bot-voice-legacy-routes'
import { botReadReserve, viewVoiceArea } from './bot-voice-store'
import { checkReserveVoice, reserveWorkingKey } from './reserve-preferences'
import { reserveInvalid, sentReserve } from './voice-reserve'

import type { AccountVoices } from './account-voices'
import type { Area, AreaValues, SavedArea } from './bot-voice-areas'
import type { BotVoiceStore } from './bot-voice-store'
import type { VoiceCapabilities } from './capabilities'
import type { VoiceKeyStore } from './keys'
import type { ReserveEntry, ReserveOffer } from './voice-reserve'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

export { ownedBot } from '@/mexerica/bot-storage/access'

type Ctx = Context<AuthedEnv>

export type BotVoiceDeps = {
  bots: BotVoiceStore
  store: Pick<VoiceKeyStore, 'list' | 'get'>
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  /** The maker's own voices, for a provider that reads with them. */
  account?: AccountVoices
  now: () => Date
}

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
const wantsReserve = (c: Ctx, area: Area) =>
  area === 'readAloud' && c.req.query('reserveVersion') === '1'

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
  const read = async (bot: OwnedBot, area: Area, reserve: boolean, voice: VoiceCapabilities) => {
    if (area === 'tools') return botToolArea(forTools(bot))
    const profile = await deps.bots.profile(bot)
    const view = viewVoiceArea(profile, area)

    return reserve ? { ...view, reserve: botReadReserve(profile, voice.reserve) } : view
  }
  const target = async (c: Ctx, botId: string) => {
    const bot = await scopedVoiceBot(c, botId, deps.ownedBot)

    if (!bot) throw notFound()

    return bot
  }
  const validate = async (
    bot: OwnedBot,
    area: Area,
    value: AreaValues[Area] | null | undefined,
  ) => {
    if (area === 'tools' || !value || !('enabled' in value) || !value.enabled) return
    const choice = value.choice

    if (!choice || choice.provider === 'device') return
    const { provider } = choice
    const keys = await deps.store.list(bot.userId)

    if (!keys.some((key) => key.provider === provider && key.status === 'ok'))
      throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')
    if (area === 'readAloud') await checkReserveVoice(deps.account, bot.userId, choice)
  }
  const write = async (
    c: Ctx,
    bot: OwnedBot,
    area: Area,
    value: AreaValues[Area] | null | undefined,
    ifRevision: string,
    reserve?: { choice?: ReserveEntry<'readAloud'> | null; offer: ReserveOffer | undefined },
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
        return saveReadArea(
          c,
          bot,
          value as AreaValues['readAloud'] | null | undefined,
          ifRevision,
          reserve,
        )
      case 'live':
        return deps.bots.saveArea(bot, area, value as AreaValues['live'] | null, ifRevision)
    }
  }
  const saveReadArea = async (
    c: Ctx,
    bot: OwnedBot,
    value: AreaValues['readAloud'] | null | undefined,
    revision: string,
    reserve?: { choice?: ReserveEntry<'readAloud'> | null; offer: ReserveOffer | undefined },
  ) => {
    if (reserve?.choice) {
      const profile = await deps.bots.profile(bot)
      const proposed =
        value === undefined
          ? viewVoiceArea(profile, 'readAloud').value
          : (value ?? legacyArea('readAloud', profile?.choice))

      if (!proposed.enabled || proposed.choice?.provider !== reserve.choice.primaryProvider)
        throw reserveInvalid()
      await reserveWorkingKey(deps.store, bot.userId, reserve.choice.primaryProvider)
      await reserveWorkingKey(deps.store, bot.userId, reserve.choice.choice.provider)
      if (!value) await checkReserveVoice(deps.account, bot.userId, proposed.choice)
      await checkReserveVoice(deps.account, bot.userId, reserve.choice.choice)
    }
    const current = reserve?.choice ? await target(c, bot.botId) : bot

    return deps.bots.saveArea(current, 'readAloud', value, revision, reserve)
  }
  const changes = (
    area: Area,
    c: Ctx,
    voice: VoiceCapabilities,
    raw: unknown,
    fields: string[],
  ) => {
    const enabled = wantsReserve(c, area)
    const body = onlyFields(raw, enabled ? [...fields, 'value', 'reserve'] : [...fields, 'value'])

    if (enabled && body.value === undefined && body.reserve === undefined) throw reserveInvalid()
    const value =
      enabled && body.value === undefined
        ? undefined
        : sentArea(area, body.value, voice, deps.now())
    const reserve = enabled
      ? {
          offer: voice.reserve,
          choice:
            body.reserve === undefined
              ? undefined
              : sentReserve('readAloud', body.reserve, voice, deps.now()),
        }
      : undefined

    return { body, value, reserve }
  }

  app.get('/settings/:area', async (c) => {
    const area = areaOf(c.req.param('area'))

    const voice = offer(area)

    teamOf(c)
    const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))]

    if (ids.length > BOT_VOICE_IDS_MAX) throw invalidArea()
    const found = await Promise.all(
      ids.map(async (id) => {
        const bot = await scopedVoiceBot(c, areaBotId(id), deps.ownedBot)

        return bot ? [[id, await read(bot, area, wantsReserve(c, area), voice)] as const] : []
      }),
    )

    return c.json({ bots: Object.fromEntries(found.flat()) })
  })
  app.get('/:botId/settings/:area', async (c) => {
    const area = areaOf(c.req.param('area'))

    const voice = offer(area)

    return c.json(
      await read(await target(c, c.req.param('botId')), area, wantsReserve(c, area), voice),
    )
  })
  app.patch('/:botId/settings/:area', settingsBodyLimit, async (c) => {
    const area = areaOf(c.req.param('area'))
    const voice = offer(area)
    const bot = await target(c, c.req.param('botId'))
    const { body, value, reserve } = changes(area, c, voice, await c.req.json().catch(() => null), [
      'ifRevision',
    ])
    const ifRevision = areaRevision(body.ifRevision)

    await validate(bot, area, value)

    return c.json(await write(c, await target(c, bot.botId), area, value, ifRevision, reserve))
  })
  app.post('/settings/:area/batch', settingsBodyLimit, async (c) => {
    const area = areaOf(c.req.param('area'))
    const voice = offer(area)

    teamOf(c)
    const { body, value, reserve } = changes(area, c, voice, await c.req.json().catch(() => null), [
      'bots',
    ])

    if (!Array.isArray(body.bots) || body.bots.length < 1 || body.bots.length > BOT_VOICE_IDS_MAX)
      throw invalidArea()
    const bots = (body.bots as unknown[]).map((item) => {
      const fields = onlyFields(item, ['botId', 'ifRevision'])

      return { botId: areaBotId(fields.botId), ifRevision: areaRevision(fields.ifRevision) }
    })

    if (new Set(bots.map((bot) => bot.botId)).size !== bots.length) throw invalidArea()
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
          ...(await write(c, await target(c, botId), area, value, ifRevision, reserve)),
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

  mountLegacyBotVoiceRoutes(app, deps, available, BOT_VOICE_IDS_MAX)
  mountAreaRoutes(app, deps, available)

  return app
}
