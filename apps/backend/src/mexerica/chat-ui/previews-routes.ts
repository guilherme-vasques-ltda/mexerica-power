// Link previews (MEP-1100) and maps (MEP-1101) in chat, mounted at
// /teams/:teamId/mexerica-chat-previews. The app asks here instead of opening the page or the map
// server itself; a team that turned one off gets none, and its Bots are not offered that block
// (`teamUiCatalog`).
import {
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAX_MAP_PINS,
  mapPinSchema,
  safeHttpsUrlSchema,
} from '@mexerica/chat-ui'
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { linkPreview } from './link-unfurl'
import { staticMap } from './map-provider'
import { mongoChatPreviewSettingsStore } from './previews-settings'

import type { ChatPreviewSettings, ChatPreviewSettingsStore } from './previews-settings'
import type { MiddlewareHandler } from 'hono'

type Variables = { teamId: string; userId: string; cliToken?: unknown; agentRun?: unknown }

const SWITCHED: Record<string, keyof ChatPreviewSettings> = {
  'link-preview@1': 'linkPreviews',
  'map@1': 'maps',
  'task-board@1': 'visuals',
  'layout-plan@1': 'visuals',
  'quantity-estimate@1': 'visuals',
}

/** The blocks a turn may offer: the client's, without those the team switched off. */
export async function teamUiCatalog(
  teamId: string | undefined,
  uiCatalog: readonly string[] | undefined,
  store: ChatPreviewSettingsStore = mongoChatPreviewSettingsStore(),
): Promise<readonly string[] | undefined> {
  if (!teamId || !uiCatalog?.some((id) => id in SWITCHED)) return uiCatalog
  const settings = await store
    .read(teamId)
    .catch(() => ({ linkPreviews: false, maps: false, visuals: false }))

  return uiCatalog.filter((id) => !(id in SWITCHED) || settings[SWITCHED[id]!])
}

const settingsPatch = z
  .object({
    linkPreviews: z.boolean().optional(),
    maps: z.boolean().optional(),
    visuals: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'Change at least one switch')

const mapRequest = z
  .object({
    pins: z.array(mapPinSchema).min(1).max(MAX_MAP_PINS),
    zoom: z.number().int().min(MAP_MIN_ZOOM).max(MAP_MAX_ZOOM).optional(),
  })
  .strict()

export function createChatPreviewRoutes(
  adminOnly: MiddlewareHandler,
  deps: {
    store: ChatPreviewSettingsStore
    preview: typeof linkPreview
    map: (pins: z.infer<typeof mapRequest>['pins'], zoom?: number) => ReturnType<typeof staticMap>
  } = {
    store: mongoChatPreviewSettingsStore(),
    preview: linkPreview,
    map: (pins, zoom) => staticMap(pins, zoom),
  },
) {
  const routes = new Hono<{ Variables: Variables }>()

  // Only a signed-in person's app asks: a Bot's or the CLI's token cannot use this server to open
  // pages or read map tiles.
  routes.use('*', async (c, next) => {
    if (c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'forbidden', 'Only signed-in members can use link previews and maps')
    }
    c.header('Cache-Control', 'no-store')
    await next()
  })

  routes.get('/settings', async (c) => c.json(await deps.store.read(c.get('teamId'))))

  routes.put('/settings', adminOnly, zv('json', settingsPatch), async (c) => {
    await deps.store.save(c.get('teamId'), c.req.valid('json'), c.get('userId'))

    return c.json(await deps.store.read(c.get('teamId')))
  })

  routes.get('/link', zv('query', z.object({ url: safeHttpsUrlSchema })), async (c) => {
    const { linkPreviews } = await deps.store.read(c.get('teamId'))

    if (!linkPreviews) return c.json({ enabled: false, preview: null })

    return c.json({ enabled: true, preview: await deps.preview(c.req.valid('query').url) })
  })

  routes.post('/map', zv('json', mapRequest), async (c) => {
    const { maps } = await deps.store.read(c.get('teamId'))

    if (!maps) return c.json({ enabled: false, map: null })
    const { pins, zoom } = c.req.valid('json')

    return c.json({ enabled: true, map: await deps.map(pins, zoom) })
  })

  return routes
}
