import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'

import { projectPlugins } from './projection'
import { officialRegistry } from './registry'
import { currentSources } from './sources'

import type { Sources } from './projection'
import type { Registry } from './registry'
import type { AuthVariables } from '@/middleware/auth'
import type { MiddlewareHandler } from 'hono'

export const PLATFORM_VERSION = 1
export const PLATFORM_API_VERSION = 1

export type PlatformDeps = {
  enabled: () => boolean
  registry: () => Registry
  sources: Sources
  guards: MiddlewareHandler[]
  /** Throws unless the caller is a person signed in to the app. */
  person: (auth: Pick<AuthVariables, 'sessionId' | 'agentRun' | 'cliToken'>) => void
}

const defaults: Omit<PlatformDeps, 'person'> = {
  enabled: () => config.mexericaPluginPlatform.enabled,
  registry: officialRegistry,
  sources: currentSources,
  guards: [requireAuth, requireTeamMember() as MiddlewareHandler],
}

/** Read-only, behind a flag: with the flag off the routes do not exist, before any guard answers. Mounted under `/v1`. */
export function createPlatformRoutes(
  person: PlatformDeps['person'],
  overrides: Partial<Omit<PlatformDeps, 'person'>> = {},
) {
  const deps = { ...defaults, ...overrides }
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('/:teamId/*', async (_c, next) => {
    if (!deps.enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.use('/:teamId/*', ...deps.guards)
  app.use('/:teamId/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    person(c.var)
    await next()
  })

  app.get('/:teamId/capabilities', (c) =>
    c.json({ platform: { version: PLATFORM_VERSION, apiVersion: PLATFORM_API_VERSION } }),
  )

  app.get('/:teamId/catalog', (c) => {
    const scope = { userId: c.get('userId'), teamId: c.req.param('teamId').toLowerCase() }

    return c.json({
      version: PLATFORM_VERSION,
      plugins: projectPlugins(deps.registry(), scope, deps.sources),
    })
  })

  return app
}
