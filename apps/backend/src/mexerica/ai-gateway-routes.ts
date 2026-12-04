import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getMyTeams, getTeamMembership } from '@/lib/identity'
import { teams } from '@/lib/identity/shared'
import { AppError } from '@/lib/errors'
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

/** The caller's team: the one the app names, if they belong to it, else their only team. */
async function callerTeam(userId: string, named: string | undefined) {
  if (named) {
    if (!ObjectId.isValid(named) || !(await getTeamMembership(userId, named))) {
      throw new AppError(403, 'forbidden', 'You are not a member of this team')
    }

    return named
  }
  const mine = await getMyTeams(userId)

  return mine.length === 1 ? (mine[0]?.id ?? null) : null
}

async function teamPlan(teamId: string | null) {
  if (!teamId) return 'none'
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { billing: 1 } })
  const plan = team?.billing?.plan

  return typeof plan === 'string' && plan ? plan : 'none'
}

export function createMexericaAiRoutes(
  settings: AiGatewaySettings = config.mexericaAiGateway,
  store: AiGatewayStore = mongoAiGatewayStore(),
  upstream: typeof fetch = fetch,
  caller: (userId: string, team: string | undefined) => Promise<AiCaller> = async (
    userId,
    team,
  ) => {
    const teamId = await callerTeam(userId, team)

    return { userId, teamId, plan: await teamPlan(teamId) }
  },
) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const requireEnabled = createMiddleware(async (_c, next) => {
    if (!settings.enabled) {
      throw new AppError(404, 'mexerica_ai_disabled', 'IA do Mexerica is not available')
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

  app.get('/v1/models', requireAuth, requireSignedInPerson, requireEnabled, (c) =>
    c.json({
      object: 'list',
      data: settings.routes.map((r) => ({ id: r.id, object: 'model', owned_by: 'mexerica' })),
    }),
  )

  app.post('/v1/chat/completions', requireAuth, requireSignedInPerson, requireEnabled, async (c) =>
    forwardChatCompletion({
      settings,
      store,
      caller: await caller(c.get('userId'), c.req.header('x-mexerica-team')),
      body: await c.req.json().catch(() => null),
      signal: c.req.raw.signal,
      fetch: upstream,
    }),
  )

  return app
}
