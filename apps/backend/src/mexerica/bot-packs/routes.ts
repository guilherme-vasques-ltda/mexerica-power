// `/agent/mexerica-bot-packs` (MEP-1574): the Bot's owner chooses, for each server,
// connection and team skill the Bot may already use, `always`, `catalog` or `off`. Announced at `capabilities`; with the
// feature off every route answers 404, as an older server does.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { ownBot } from '@/mexerica/transcription/bot-tools-routes'
import { requireKeyOwner } from '@/mexerica/voice/key-owner'

import { livePackDeps, readPackContext, saveBotStates } from './context'
import {
  CATALOG_MAX_BYTES,
  CATALOG_MAX_ITEMS,
  MAX_STATES,
  PACK_KINDS,
  kindOf,
  parsePackStates,
  stateOf,
} from './model'

import type { PackContext, PackDeps } from './context'
import type { PackItem, PackKind, PackStates } from './model'

/**
 * `kinds` names what the app shows, so its choice replaces only that. An app from before the other
 * kinds sends none and shows servers only: what the owner chose for the rest is kept.
 */
const body = z
  .object({
    states: z.record(z.string(), z.string()),
    kinds: z.array(z.enum(PACK_KINDS)).max(PACK_KINDS.length).default(['mcp']),
  })
  .strict()

/**
 * The choice to save, or null when it names a pack the app did not say it shows. A choice for a pack
 * not in the list now (an account that must sign in again) is kept, as long as there is room.
 */
export function mergedStates(
  saved: PackStates,
  sent: PackStates,
  kinds: readonly PackKind[],
  listed: ReadonlySet<string>,
): PackStates | null {
  if (Object.keys(sent).some((id) => !kinds.includes(kindOf(id)))) return null
  const rest = Object.entries(saved)
  const kept = {
    ...Object.fromEntries(rest.filter(([id]) => !kinds.includes(kindOf(id)))),
    ...sent,
  }
  const unlisted = rest.filter(([id]) => kinds.includes(kindOf(id)) && !listed.has(id))
  const room = Math.max(0, MAX_STATES - Object.keys(kept).length)

  return { ...Object.fromEntries(unlisted.slice(0, room)), ...kept }
}

/** An app from before the other kinds refuses a list with one it does not know, so they go apart. */
export function packView({ items, states }: Pick<PackContext, 'items' | 'states'>) {
  const shown = (item: PackItem) => ({
    id: item.id,
    kind: item.kind,
    name: item.title ?? item.name,
    description: item.description,
    state: stateOf(states, item.id),
  })

  const listed = new Set(items.map((item) => item.id))
  const missing = Object.entries(states).some(
    ([id, state]) => state === 'catalog' && kindOf(id) === 'skill' && !listed.has(id),
  )

  return {
    ...(missing ? { missingRequestedSkill: true } : {}),
    packs: items.filter((item) => item.kind === 'mcp').map(shown),
    otherPacks: items.filter((item) => item.kind !== 'mcp').map(shown),
  }
}

export function createBotPackRoutes(deps: PackDeps = livePackDeps) {
  const app = new Hono<{ Variables: { userId: string } }>()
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

    return packView(context)
  }

  app.get(`${base}/bots/:botId/packs`, requireKeyOwner, async (c) => {
    const bot = await ownBot(c)

    return c.json(await view(bot.botId, bot.teamId))
  })

  app.put(`${base}/bots/:botId/packs`, requireKeyOwner, zv('json', body), async (c) => {
    const bot = await ownBot(c)
    const { states: sent, kinds } = c.req.valid('json')
    const states = parsePackStates(sent)

    if (!states) throw new AppError(400, 'packs_invalid', 'These pack choices are not valid')
    const context = await readPackContext(bot.botId, bot.teamId, deps)

    if (!context) throw new AppError(404, 'not_found', 'Bot not found')
    const known = new Set(context.items.map((item) => item.id))

    if (Object.keys(states).some((id) => !known.has(id)))
      throw new AppError(400, 'packs_unknown', 'A pack is not one this Bot may use')
    const merged = mergedStates(context.states, states, kinds, known)

    if (!merged || Object.keys(merged).length > MAX_STATES)
      throw new AppError(400, 'packs_invalid', 'These pack choices are not valid')
    await saveBotStates(bot, merged, deps)

    return c.json(await view(bot.botId, bot.teamId))
  })

  return app
}
