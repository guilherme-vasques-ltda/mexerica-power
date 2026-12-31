import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { forwardChatCompletion } from './ai-gateway'
import { overDailySpend, utcDay } from './ai-gateway-budget'
import { mexericaAiAllowed } from './ai-gateway-account'
import { mongoAiGatewayStore } from './ai-gateway-store'
import { turnCaller } from './ai-gateway-turn'
import { meterAiUsage } from './metering/sources'

import type { AiCaller, AiGatewaySettings, AiGatewayStore, ForwardInput } from './ai-gateway'
import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to the app; a CLI token, a Bot or a task's run token cannot. */
const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
    throw new AppError(403, 'session_required', 'Sign in to the app to use IA do Mexerica')
  }
  await next()
})

export function createMexericaAiRoutes(
  gateway: AiGatewaySettings = config.mexericaAiGateway,
  store: AiGatewayStore = mongoAiGatewayStore(),
  upstream: typeof fetch = fetch,
  caller: (authorization: string | undefined) => Promise<AiCaller> = turnCaller,
  allowed: (userId: string) => Promise<boolean> = mexericaAiAllowed(gateway.allowedUsers),
  meter: ForwardInput['meter'] = meterAiUsage,
) {
  const settings = { ...gateway, routes: chatRoutes(gateway.routes) }
  const app = new Hono<{ Variables: AuthVariables }>()
  const requireEnabled = createMiddleware(async (_c, next) => {
    if (!settings.enabled) {
      throw new AppError(404, 'mexerica_ai_disabled', 'IA do Mexerica is not available')
    }
    await next()
  })

  const requireToken = createMiddleware(async (c, next) => {
    if (!c.req.header('Authorization')?.startsWith('Bearer ')) {
      throw new AppError(401, 'unauthorized', 'Authentication required')
    }
    await next()
  })

  /** Who pays for the request, once they are known to be allowed. */
  const payer = async (authorization: string | undefined) => {
    const who = await caller(authorization)

    if (!(await allowed(who.userId))) {
      throw new AppError(
        403,
        'mexerica_ai_not_allowed',
        'IA do Mexerica is not available for this account',
      )
    }

    return who
  }

  /** Whether this person is offered IA do Mexerica today. */
  const offered = async (userId: string) =>
    settings.enabled &&
    settings.routes.length > 0 &&
    !(await overDailySpend(settings, store, utcDay(new Date()))) &&
    (await allowed(userId))

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/capabilities', requireAuth, requireSignedInPerson, async (c) =>
    c.json(
      (await offered(c.get('userId')))
        ? { mexericaAi: { version: 1, models: settings.routes.map((r) => r.id) } }
        : {},
    ),
  )

  app.get('/v1/models', requireToken, requireEnabled, async (c) => {
    await payer(c.req.header('Authorization'))

    return c.json({
      object: 'list',
      data: settings.routes.map((r) => ({ id: r.id, object: 'model', owned_by: 'mexerica' })),
    })
  })

  app.post('/v1/chat/completions', requireToken, requireEnabled, async (c) =>
    forwardChatCompletion({
      settings,
      store,
      caller: await payer(c.req.header('Authorization')),
      body: await c.req.json().catch(() => null),
      signal: c.req.raw.signal,
      fetch: upstream,
      meter,
    }),
  )

  return app
}
