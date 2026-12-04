import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { verifyAgentForActor } from '@/lib/agents/identity'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teams } from '@/lib/identity/shared'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { requireAuth } from '@/middleware/auth/core'

import { forwardChatCompletion } from './ai-gateway'
import { mongoAiGatewayStore } from './ai-gateway-store'

import type { AiCaller, AiGatewaySettings, AiGatewayStore } from './ai-gateway'
import type { AuthVariables } from '@/middleware/auth'

/** Only a person signed in to the app; a CLI token, a Bot or a task's run token cannot. */
const requireSignedInPerson = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
    throw new AppError(403, 'session_required', 'Sign in to the app to use IA do Mexerica')
  }
  await next()
})

async function teamPlan(teamId: string) {
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { billing: 1 } })
  const plan = team?.billing?.plan

  return typeof plan === 'string' && plan ? plan : 'none'
}

const refuse = () =>
  new AppError(
    403,
    'mexerica_ai_turn_required',
    'IA do Mexerica answers only an agent conversation turn',
  )

/**
 * Who a request counts for, from the conversation token the runtime holds for the turn that made
 * it: the person who sent the turn, or the conversation's owner when nobody did (a trigger, a
 * schedule) and always for a Bot, which acts as its owner wherever it is called. The team and plan
 * are the conversation's, so a person in several teams counts where the conversation lives.
 */
export async function turnCaller(authorization: string | undefined): Promise<AiCaller> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : ''

  if (!token) throw new AppError(401, 'unauthorized', 'Authentication required')
  const claims = verifyPreviewMcpToken(token)

  if (!claims || claims.lim) throw refuse()
  if (await isTokenRevoked(claims)) {
    throw new AppError(401, 'token_revoked', 'This conversation token has been revoked')
  }
  if (![claims.sub, claims.own, claims.tid].every((id) => ObjectId.isValid(id))) throw refuse()
  const conversation = await agentConversations().findOne(
    { sessionId: claims.sid, userId: claims.own },
    { projection: { _id: 0, teamId: 1, kind: 1, avatar: 1 } },
  )

  if (!conversation || conversation.teamId !== claims.tid) throw refuse()
  const userId = claims.hum && !isBot(conversation) ? claims.sub : claims.own

  if (
    !(await verifyAgentForActor(userId, claims.own, claims.sid)) ||
    !(await getTeamMembership(userId, claims.tid))
  ) {
    throw refuse()
  }

  return { userId, teamId: claims.tid, plan: await teamPlan(claims.tid) }
}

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
