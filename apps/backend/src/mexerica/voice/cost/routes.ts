// `/mexerica-voice/cost` (MEP-947): the month's voice use on the person's own keys, its approximate
// cost at the providers' list prices, the table for the calculator, and the optional monthly cap.
// Announced as `cost` in the voice offer; off, the routes answer 404 as from an older server.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { capBody, personCost } from './cap'
import { costSummary } from './estimate'
import { VOICE_PRICES } from './prices'

import type { VoiceCostDeps } from './cap'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

type Ctx = Context<AuthedEnv>

export type CostRouteDeps = VoiceCostDeps & {
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  now: () => Date
}

const prices = VOICE_PRICES.map(
  ({ block, provider, models, usd, unit, upTo, checkedAt, source }) => ({
    block,
    provider,
    ...(models ? { models: [...models] } : {}),
    usd,
    unit,
    ...(upTo ? { upTo } : {}),
    checkedAt,
    source,
  }),
)

export function voiceCostRoutes(enabled: () => boolean, deps: CostRouteDeps) {
  const app = new Hono<AuthedEnv>()

  app.use('*', async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Voice cost is not available')
    await next()
  })
  app.get('/', async (c) => {
    const { summary, capUsd, state } = await personCost(deps, c.get('userId'), deps.now())

    return c.json({ ...summary, cap: { usd: capUsd, state }, prices })
  })
  app.put('/cap', async (c) => {
    const usd = capBody(await c.req.json().catch(() => null))

    await deps.caps.save(c.get('userId'), usd)
    const { summary, capUsd, state } = await personCost(deps, c.get('userId'), deps.now())

    return c.json({ ...summary, cap: { usd: capUsd, state }, prices })
  })
  // A Bot's use is its maker's alone: anyone else is answered as if the Bot did not exist.
  app.get('/bots/:botId', async (c) => {
    const bot = await deps.ownedBot(c, c.req.param('botId'))

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    const now = deps.now()

    return c.json(
      costSummary(now.toISOString().slice(0, 7), await deps.usage(bot.userId, now, bot.botId)),
    )
  })

  return app
}
