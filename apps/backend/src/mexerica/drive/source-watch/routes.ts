import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { researchRunDeps } from '@/mexerica/research/wiring'

import { failed, json, parsed } from '../../bot-storage/http'
import { watchDocuments } from './documents'
import { approveWatch, checkWatch, createWatch, listWatches, showWatch } from './service'
import { mongoSourceWatches } from './store'

import type { Actor } from '../access'
import type { AuthedEnv } from '@/mexerica/bot-storage/access'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'
import type { Context, Hono } from 'hono'

const id = z.string().regex(/^[\w-]{1,128}$/u)
const create = z
  .object({
    botId: id,
    documentIds: z.array(id).min(1).max(8),
    service: z.enum(['exa', 'firecrawl']),
    url: z.url().max(2048),
    statement: z
      .string()
      .trim()
      .min(1)
      .max(1_000)
      .regex(/^[^\r\n]+$/u),
  })
  .strict()
const check = z.object({ revision: z.uuid() }).strict()
const approve = check.extend({
  documentId: id,
  version: z.number().int().positive().safe(),
  sequence: z.number().int().positive().safe(),
})

export const sourceWatchesOn = () =>
  config.mexericaResearch.enabled && config.mexericaResearch.driveSourceWatches === true

export function registerSourceWatches(
  app: Hono<AuthedEnv>,
  base: string,
  enter: (c: Context<AuthedEnv>) => Promise<{ ctx: BotStorageContext; actor: Actor }>,
) {
  const research = researchRunDeps()
  const begin = async (c: Context<AuthedEnv>) => {
    if (!sourceWatchesOn()) throw new AppError(404, 'not_found', 'Source watches are unavailable')
    const {
      ctx,
      actor: { userId, teamId },
    } = await enter(c)

    if (await research.deletionPending(userId))
      throw new AppError(404, 'not_found', 'Source watches are unavailable')

    return {
      deps: { store: mongoSourceWatches, docs: watchDocuments(ctx), research },
      owner: { userId, teamId },
    }
  }
  const path = `${base}/source-watches`

  app.get(path, async (c) => {
    const { deps, owner } = await begin(c)

    return c.json({ watches: await listWatches(deps, owner) })
  })
  app.post(path, async (c) => {
    const { deps, owner } = await begin(c)

    return c.json(await createWatch(deps, owner, parsed(create, await json(c))).catch(failed))
  })
  app.get(`${path}/:watchId`, async (c) => {
    const { deps, owner } = await begin(c)

    return c.json(await showWatch(deps, owner, c.req.param('watchId') ?? '').catch(failed))
  })
  app.post(`${path}/:watchId/check`, async (c) => {
    const { deps, owner } = await begin(c)
    const { revision } = parsed(check, await json(c))

    return c.json(
      await checkWatch(deps, owner, c.req.param('watchId') ?? '', revision).catch(failed),
    )
  })
  app.post(`${path}/:watchId/approve`, async (c) => {
    const { deps, owner } = await begin(c)
    const input = parsed(approve, await json(c))

    return c.json(
      await approveWatch(deps, owner, c.req.param('watchId') ?? '', input).catch(failed),
    )
  })
  app.delete(`${path}/:watchId`, async (c) => {
    const { deps, owner } = await begin(c)

    await deps.store.stop(owner, c.req.param('watchId') ?? '')

    return c.json({ ok: true })
  })
}
