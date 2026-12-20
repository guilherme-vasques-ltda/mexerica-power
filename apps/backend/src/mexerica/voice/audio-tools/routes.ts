// `/mexerica-voice/audio-tools` (MEP-945): each person's choice of audio tools per service and the
// Bots that may use them, and the same switch seen from one Bot. Announced as `audioTools` in the
// voice offer, so an app asks before calling; off, the routes answer 404 as from an older server.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { audioChoiceBody, audioChoiceOf, botAllowed, namedBots, withBot } from './choice'

import type { AudioToolsChoice } from './choice'
import type { AudioToolsStore } from './store'
import type { VoiceCapabilities, VoiceProvider } from '../capabilities'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

type Ctx = Context<AuthedEnv>

export type AudioRouteDeps = {
  choices: AudioToolsStore
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
}

const botBody = z.object({ services: z.object({ elevenlabs: z.boolean() }).strict() }).strict()

const notFound = (message: string) => new AppError(404, 'not_found', message)

async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(422, 'invalid_input', 'Invalid audio tools choice')

  return parsed.data
}

export function audioToolRoutes(offer: () => VoiceCapabilities | undefined, deps: AudioRouteDeps) {
  const app = new Hono<AuthedEnv>()
  const services = () => {
    const tools = offer()?.audioTools

    if (!tools) throw notFound('Audio tools are not available')

    return tools.services
  }
  const serviceOf = (value: string): VoiceProvider => {
    const service = services().find((name) => name === value)

    if (!service) throw notFound('Unknown audio service')

    return service
  }
  const owned = async (c: Ctx, botId: string) => {
    const bot = await deps.ownedBot(c, botId)

    if (!bot) throw notFound('Bot not found')

    return bot
  }
  /** Only the person's own Bots join a choice; those it already named stay, from any team. */
  const checkNew = async (c: Ctx, before: AudioToolsChoice, after: AudioToolsChoice) => {
    const known = new Set(namedBots(before.bots))

    await Promise.all(
      namedBots(after.bots)
        .filter((id) => !known.has(id))
        .map((id) => owned(c, id)),
    )
  }

  app.get('/bots/:botId', async (c) => {
    const listed = services()
    const bot = await owned(c, c.req.param('botId'))
    const entries = await Promise.all(
      listed.map(async (service) => {
        const choice = await deps.choices.read(bot.userId, service)

        return [service, { enabled: choice.enabled, allowed: botAllowed(choice, bot.botId) }]
      }),
    )

    return c.json({ services: Object.fromEntries(entries) })
  })
  app.put('/bots/:botId', async (c) => {
    services()
    const bot = await owned(c, c.req.param('botId'))
    const sent = await body(c, botBody)
    const choice = await deps.choices.read(bot.userId, 'elevenlabs')

    if (sent.services.elevenlabs && !choice.enabled)
      throw new AppError(409, 'voice_audio_tools_off', 'Turn the service on first')
    const next = withBot(choice, bot.botId, sent.services.elevenlabs)

    await deps.choices.save(bot.userId, 'elevenlabs', next)

    return c.json({
      services: { elevenlabs: { enabled: next.enabled, allowed: botAllowed(next, bot.botId) } },
    })
  })
  app.get('/:service', async (c) => {
    const service = serviceOf(c.req.param('service'))

    return c.json({ choice: await deps.choices.read(c.get('userId'), service) })
  })
  app.put('/:service', async (c) => {
    const service = serviceOf(c.req.param('service'))
    const userId = c.get('userId')
    const next = audioChoiceOf(await body(c, audioChoiceBody))

    await checkNew(c, await deps.choices.read(userId, service), next)
    await deps.choices.save(userId, service, next)

    return c.json({ choice: next })
  })

  return app
}
