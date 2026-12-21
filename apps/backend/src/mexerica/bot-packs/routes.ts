// `/agent/mexerica-bot-packs` (MEP-1574): the Bot's owner chooses, for each connected server or team
// skill the Bot may already use, `always`, `catalog` or `off`. Announced at `capabilities`; with the
// feature off every route answers 404, as an older server does.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { ownBot } from '@/mexerica/transcription/bot-tools-routes'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { livePackDeps, readPackContext } from './context'
import { CATALOG_MAX_BYTES, CATALOG_MAX_ITEMS, MAX_STATES, parsePackStates, stateOf } from './model'

import type { PackDeps } from './context'
import type { AuthVariables } from '@/middleware/auth'

const body = z.object({ states: z.record(z.string(), z.string()) }).strict()

export function createBotPackRoutes(deps: PackDeps = livePackDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const base = '/mexerica-bot-packs'

  app.use(`${base}/*`, async (c, next) => {
    if (!deps.enabled()) throw new AppError(404, 'not_found', 'Not found')
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.get(`${base}/capabilities`, requireKeyOwner, (c) =>
    c.json({
      botPacks: {
        version: 1,
        limits: {
          states: MAX_STATES,
          catalogItems: CATALOG_MAX_ITEMS,
          catalogBytes: CATALOG_MAX_BYTES,
        },
      },
    }),
  )

  const view = async (botId: string, teamId: string) => {
    const context = await readPackContext(botId, teamId, deps)

    if (!context) throw new AppError(404, 'not_found', 'Bot not found')

    return {
      packs: context.items.map((item) => ({
        id: item.id,
        kind: item.kind,
        name: item.name,
        description: item.description,
        state: stateOf(context.states, item.id),
      })),
    }
  }

  app.get(`${base}/bots/:botId/packs`, requireKeyOwner, async (c) => {
    const bot = await ownBot(c)

    return c.json(await view(bot.botId, bot.teamId))
  })

  app.put(`${base}/bots/:botId/packs`, requireKeyOwner, zv('json', body), async (c) => {
    const bot = await ownBot(c)
    const states = parsePackStates(c.req.valid('json').states)

    if (!states) throw new AppError(400, 'packs_invalid', 'These pack choices are not valid')
    const context = await readPackContext(bot.botId, bot.teamId, deps)

    if (!context) throw new AppError(404, 'not_found', 'Bot not found')
    const known = new Set(context.items.map((item) => item.id))

    if (Object.keys(states).some((id) => !known.has(id)))
      throw new AppError(400, 'packs_unknown', 'A pack is not one this Bot may use')
    await deps.store.saveStates(bot, states, deps.now())

    return c.json(await view(bot.botId, bot.teamId))
  })

  return app
}
