import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { requireAuth } from '@/middleware/auth/core'

import { forwardChatCompletion } from './ai-gateway'
import { mongoAiGatewayStore } from './ai-gateway-store'
import { turnCaller } from './ai-gateway-turn'

import type { AiCaller, AiGatewaySettings, AiGatewayStore } from './ai-gateway'
import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to the app; a CLI token, a Bot or a task's run token cannot. */
const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
    throw new AppError(403, 'session_required', 'Sign in to the app to use IA do Mexerica')
  }
  await next()
})

export function createMexericaAiRoutes(
  settings: AiGatewaySettings = config.mexericaAiGateway,
  store: AiGatewayStore = mongoAiGatewayStore(),
  upstream: typeof fetch = fetch,
  caller: (authorization: string | undefined) => Promise<AiCaller> = turnCaller,
) {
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

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/capabilities', requireAuth, requireSignedInPerson, (c) =>
    c.json(
      settings.enabled
        ? { mexericaAi: { version: 1, models: settings.routes.map((r) => r.id) } }
        : {},
    ),
  )

  app.get('/v1/models', requireToken, requireEnabled, async (c) => {
    await caller(c.req.header('Authorization'))

    return c.json({
      object: 'list',
      data: settings.routes.map((r) => ({ id: r.id, object: 'model', owned_by: 'mexerica' })),
    })
  })

  app.post('/v1/chat/completions', requireToken, requireEnabled, async (c) =>
    forwardChatCompletion({
      settings,
      store,
      caller: await caller(c.req.header('Authorization')),
      body: await c.req.json().catch(() => null),
      signal: c.req.raw.signal,
      fetch: upstream,
    }),
  )

  return app
}
