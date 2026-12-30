import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { sourceUrl, view } from './model'
import { readManagedSource, refreshSource } from './refresh'

import type { ResearchRouteDeps } from '../routes'
import type { ManagedSourceDeps } from './refresh'
import type { AuthedEnv } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

const path = '/bots/:botId/source'
const settings = z
  .object({
    url: z.string().trim().max(768),
    validHours: z.number().int().min(1).max(168),
    refreshHours: z.number().int().min(1).max(168),
  })
  .strict()
  .refine((input) => input.refreshHours <= input.validHours)
const patch = z.object({ revision: z.uuid().nullable(), source: settings.nullable() }).strict()
const missing = () => new AppError(404, 'not_found', 'Source not found')

export function sourceRoutes(deps: ResearchRouteDeps, sources: ManagedSourceDeps) {
  const app = new Hono<AuthedEnv>()
  const owner = async (ctx: Context<AuthedEnv>) => {
    const bot = await deps.ownedBot(ctx, ctx.req.param('botId') ?? '')

    if (!bot || bot.archived || !(await sources.authorize(bot))) throw missing()

    return { teamId: bot.teamId, userId: bot.userId, botId: bot.botId }
  }

  app.get(path, async (ctx) => {
    const who = await owner(ctx)

    return ctx.json(view(await readManagedSource(sources, who)))
  })
  app.put(path, async (ctx) => {
    const who = await owner(ctx)
    const parsed = patch.safeParse(await ctx.req.json().catch(() => null))

    if (!parsed.success)
      throw new AppError(422, 'invalid_input', 'Enter a source address and a valid interval')
    const { revision, source } = parsed.data
    const url = source && sourceUrl(source.url, sources.policy())

    if (source && !url) throw new AppError(422, 'invalid_input', 'Use a public HTTPS page address')
    const next = source && url ? { ...source, url: url.href } : null

    if (!(await sources.store.set(who, revision, next)))
      throw new AppError(409, 'conflict', 'The source changed elsewhere; reload and try again')

    return ctx.json(view(await readManagedSource(sources, who)))
  })
  app.post(`${path}/check`, async (ctx) => {
    const who = await owner(ctx)
    const source = await readManagedSource(sources, who)

    if (!source) throw missing()
    const refreshed = await refreshSource(sources, who, source, true)

    if (!refreshed) throw missing()

    return ctx.json(view(refreshed))
  })

  return app
}
