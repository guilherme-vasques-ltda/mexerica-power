import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { registerBrowser } from './browser'
import { connectionViews } from './connections'
import { liveDeps, resourceUrl } from './contract'
import { registerOauth } from './oauth'
import { createDiscovery, createResource } from './resource'
import { endConnection } from './store'

import type { ExternalMcpDeps } from './contract'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

/** Seeing and ending connections from the apps, by the signed-in person only: never a Bot's run. */
function createConnectionRoutes(authenticate: MiddlewareHandler, deps: ExternalMcpDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', authenticate)
  app.use('*', async (c, next) => {
    if (!deps.manageable()) throw new AppError(404, 'not_found', 'Not found')
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(403, 'session_required', 'Sign in again to continue')
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.get('/', async (c) =>
    c.json({
      /** What the person pastes in the other app, or null while no new connection is accepted. */
      address: deps.available() ? resourceUrl(deps) : null,
      connections: await connectionViews(c.get('userId')),
    }),
  )
  app.delete('/:id', async (c) => {
    if (!(await endConnection(c.req.param('id'), c.get('userId'))))
      throw new AppError(404, 'not_found', 'Connection not found')
    logEvent('info', 'external_mcp.revoked', { user_id: c.get('userId') })

    return c.json({ ok: true })
  })

  return app
}

/**
 * Other apps reading the name and state of a person's Bots (MEP-1600): a resource, an issuer and
 * keys of their own, apart from the older `/mcp` and `/oauth`, whose keys open nothing here.
 */
export function createExternalMcp(
  authenticate: MiddlewareHandler,
  deps: ExternalMcpDeps = liveDeps,
) {
  const issuer = new Hono()

  issuer.use('*', async (c, next) => {
    // Seeing and ending a connection, and giving a key back, outlive the switch.
    const ending = /\/(manage|sign-in|sign-out|revoke)$/u.test(c.req.path)
    const signedIn = /\/connections(\/|$)/u.test(c.req.path)

    if (!signedIn && !(ending ? deps.manageable() : deps.available()))
      return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404)
    await next()
  })
  issuer.route('/connections', createConnectionRoutes(authenticate, deps))
  registerOauth(issuer, deps)
  registerBrowser(issuer, deps)

  return { resource: createResource(deps), issuer, discovery: createDiscovery(deps) }
}
