import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { catalogQuery, createComposioCatalog, toolkitSlug } from './composio-catalog'
import { composioConnectionCallbackUrl } from './composio-connections'
import { configuredPersonalKeyToolkits } from './composio-personal-key'

import type { PersonalKeyConfigs } from './composio-personal-key'
import type { AuthVariables } from '@/middleware/auth'

const requireCatalogSession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId')) {
    throw new AppError(403, 'session_required', 'Sign in to use the Composio catalog')
  }
  await next()
})

export function createComposioCatalogRoutes(
  flags: {
    mexericaComposioCatalog: boolean
    mexericaComposioProjectConnectors?: boolean
    mexericaComposioPersonalKeyConfigs?: PersonalKeyConfigs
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

  app.get('/capabilities', requireAuth, requireCatalogSession, (c) => {
    const connections = available() && composioConnectionCallbackUrl() !== null
    const personalKey = connections
      ? configuredPersonalKeyToolkits(flags.mexericaComposioPersonalKeyConfigs)
      : []

    return c.json(
      available()
        ? {
            composioCatalog: true,
            ...(connections ? { composioConnections: true } : {}),
            ...(connections && flags.mexericaComposioProjectConnectors
              ? { composioProjectConnectors: true }
              : {}),
            ...(personalKey.length ? { composioHostedPersonalKey: personalKey } : {}),
          }
        : {},
    )
  })

  app.get('/services', requireAuth, requireCatalogSession, async (c) => {
    if (!available()) {
      throw new AppError(404, 'composio_catalog_disabled', 'The Composio catalog is not available')
    }

    return c.json(await catalog.listServices(catalogQuery.parse(c.req.query())))
  })

  app.get('/services/:slug/actions', requireAuth, requireCatalogSession, async (c) => {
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
