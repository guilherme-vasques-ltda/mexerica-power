import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { projectPlugins } from './projection'
import { officialRegistry } from './registry'
import { currentSources } from './sources'

import type { Sources } from './projection'
import type { Registry } from './registry'
import type { MiddlewareHandler } from 'hono'

export const PLATFORM_VERSION = 1
export const PLATFORM_API_VERSION = 1

export type PlatformDeps = {
  enabled: () => boolean
  registry: () => Registry
  sources: Sources
}

/** The mounting app's own sign-in and team guards, and the check that the caller is a person. */
export type PlatformAccess<V extends { userId: string }> = {
  guards: MiddlewareHandler[]
  /** Throws unless the caller is a person signed in to the app. */
  person: (vars: V) => void
}

const defaults: PlatformDeps = {
  enabled: () => config.mexericaPluginPlatform.catalog,
  registry: officialRegistry,
  sources: currentSources,
}

/** Read-only, behind a flag: with the flag off the routes do not exist, before any guard answers. Mounted under `/v1`. */
export function createPlatformRoutes<V extends { userId: string }>(
  access: PlatformAccess<V>,
  overrides: Partial<PlatformDeps> = {},
) {
  const deps = { ...defaults, ...overrides }
  const app = new Hono<{ Variables: V }>()

  app.use('/:teamId/*', async (_c, next) => {
    if (!deps.enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.use('/:teamId/*', ...access.guards)
  app.use('/:teamId/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    access.person(c.var as V)
    await next()
  })

  app.get('/:teamId/capabilities', (c) =>
    c.json({ platform: { version: PLATFORM_VERSION, apiVersion: PLATFORM_API_VERSION } }),
  )

  app.get('/:teamId/catalog', async (c) => {
    const scope = { userId: (c.var as V).userId, teamId: c.req.param('teamId').toLowerCase() }

    return c.json({
      version: PLATFORM_VERSION,
      plugins: await projectPlugins(deps.registry(), scope, deps.sources),
    })
  })

  return app
}
