// Link previews in chat (MEP-1100), mounted at /teams/:teamId/mexerica-chat-previews. The app
// asks here instead of opening the page itself; a team that turned previews off gets none, and
// its Bots are not offered the block (`teamUiCatalog`).
import { safeHttpsUrlSchema } from '@mexerica/chat-ui'
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { linkPreview } from './link-unfurl'
import { mongoChatPreviewSettingsStore } from './previews-settings'

import type { ChatPreviewSettingsStore } from './previews-settings'
import type { MiddlewareHandler } from 'hono'

type Variables = { teamId: string; userId: string; cliToken?: unknown; agentRun?: unknown }

const LINK_PREVIEW_ID = 'link-preview@1'

/** The blocks a turn may offer: the client's, without link previews when the team turned them off. */
export async function teamUiCatalog(
  teamId: string | undefined,
  uiCatalog: readonly string[] | undefined,
  store: ChatPreviewSettingsStore = mongoChatPreviewSettingsStore(),
): Promise<readonly string[] | undefined> {
  if (!teamId || !uiCatalog?.includes(LINK_PREVIEW_ID)) return uiCatalog
  const { linkPreviews } = await store.read(teamId).catch(() => ({ linkPreviews: false }))

  return linkPreviews ? uiCatalog : uiCatalog.filter((id) => id !== LINK_PREVIEW_ID)
}

export function createChatPreviewRoutes(
  adminOnly: MiddlewareHandler,
  deps: { store: ChatPreviewSettingsStore; preview: typeof linkPreview } = {
    store: mongoChatPreviewSettingsStore(),
    preview: linkPreview,
  },
) {
  const routes = new Hono<{ Variables: Variables }>()

  // Only a signed-in person's app asks: a Bot's or the CLI's token cannot use this server to open pages.
  routes.use('*', async (c, next) => {
    if (c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'forbidden', 'Only signed-in members can use link previews')
    }
    c.header('Cache-Control', 'no-store')
    await next()
  })

  routes.get('/settings', async (c) => c.json(await deps.store.read(c.get('teamId'))))

  routes.put(
    '/settings',
    adminOnly,
    zv('json', z.object({ linkPreviews: z.boolean() }).strict()),
    async (c) => {
      const settings = c.req.valid('json')

      await deps.store.save(c.get('teamId'), settings, c.get('userId'))

      return c.json(settings)
    },
  )

  routes.get('/link', zv('query', z.object({ url: safeHttpsUrlSchema })), async (c) => {
    const { linkPreviews } = await deps.store.read(c.get('teamId'))

    if (!linkPreviews) return c.json({ enabled: false, preview: null })

    return c.json({ enabled: true, preview: await deps.preview(c.req.valid('query').url) })
  })

  return routes
}
