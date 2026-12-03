import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { catalogQuery, createComposioCatalog, toolkitSlug } from './composio-catalog'

import type { AuthVariables } from '@/middleware/auth'

export function createComposioCatalogRoutes(
  flags: {
    mexericaComposioCatalog: boolean
    composio: { apiKey?: string }
  } = config.byos,
  catalog = createComposioCatalog(),
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const available = () => flags.mexericaComposioCatalog && Boolean(flags.composio.apiKey?.trim())

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/capabilities', requireAuth, (c) => c.json(available() ? { composioCatalog: true } : {}))

  app.get('/services', requireAuth, async (c) => {
    if (!available()) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    return c.json(await catalog.listServices(catalogQuery.parse(c.req.query())))
  })

  app.get('/services/:slug/actions', requireAuth, async (c) => {
    if (!available()) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    return c.json(
      await catalog.listActions(
        toolkitSlug.parse(c.req.param('slug')),
        catalogQuery.parse(c.req.query()),
      ),
    )
  })

  return app
}
