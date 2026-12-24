// Reserved Bots (MEP-1574, slice 9), announced on /mexerica-reserved/capabilities; an old server answers
// 404 and the apps keep showing nothing of it. The mode is set only when a Bot is created; a Bot that
// already exists is never converted. Only the owner, a person, releases it: an agent's token never
// reaches these routes, and no tool of a Bot does.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { getReadableConversation } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { fromSignedInApp, isAgentCaller } from '@/mexerica/berga/guard'
import { newBotWithTeamDefault } from '@/mexerica/default-model/apply'
import { clearReservedMarks } from '@/mexerica/reserved-bots/groups'
import {
  oincognitoPlan,
  provisionOIncognito,
  oincognitoSessionId,
} from '@/mexerica/reserved-bots/oincognito'
import { requireAuth } from '@/middleware/auth/core'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import type { OIncognitoPlan } from '@/mexerica/reserved-bots/oincognito'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

const unavailable = () =>
  new AppError(404, 'mexerica_reserved_bots_disabled', 'This server does not support this')

const missing = () => new AppError(404, 'not_found', 'Bot not found')

const setBody = z
  .object({
    reserved: z.boolean(),
    confirmRelease: z.literal(true).optional(),
    teamId: z.string().optional(),
  })
  .strict()

const provisionBody = z
  .object({ teamId: z.string().optional(), locale: z.string().min(2).max(35).optional() })
  .strict()

export type ReservedRouteDeps = {
  enabled: () => boolean
  /** Makes the OIncognito Bot for the request, in Auto Mode and reserved from its first write. */
  makeBot: (c: Ctx, teamId: string, sessionId: string, plan: OIncognitoPlan) => Promise<unknown>
}

export const defaultReservedRouteDeps: ReservedRouteDeps = {
  enabled: () => config.mexericaReservedBots.enabled,
  makeBot: (c, teamId, sessionId, plan) =>
    newBotWithTeamDefault(c, teamId, {}, (placement) =>
      createBot(
        c.get('userId'),
        teamId,
        false,
        {
          source: { via: 'new_bot' },
          madeByOwner: fromSignedInApp(c),
          title: plan.name,
          instructions: plan.instructions,
          reserved: true,
          ...placement,
        },
        sessionId,
      ),
    ),
}

async function person(c: Ctx) {
  if (isAgentCaller(c)) throw missing()
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return { userId, teamId }
}

async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})))

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return parsed.data
}

export function createReservedBotRoutes(deps: ReservedRouteDeps = defaultReservedRouteDeps) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.get('/capabilities', requireAuth, (c) => {
    if (!deps.enabled()) throw unavailable()

    return c.json({ reservedBots: 1 })
  })

  const ownBot = async (c: Ctx) => {
    const { userId, teamId } = await person(c)
    const sessionId = c.req.param('sessionId') ?? ''
    const bot = await getReadableConversation(sessionId, userId, teamId)

    if (
      !bot ||
      bot.userId !== userId ||
      bot.teamId !== teamId ||
      !bot.avatar ||
      bot.kind === 'channel' ||
      bot.parentSessionId ||
      bot.botTopicOf ||
      bot.metadata?.source === 'agent.berga'
    )
      throw missing()

    return { userId, teamId, sessionId, bot }
  }

  routes.get('/bots/:sessionId', requireAuth, async (c) => {
    if (!deps.enabled()) throw unavailable()
    const { bot } = await ownBot(c)

    return c.json({ reserved: bot.reservedFromBots === true })
  })

  routes.put('/bots/:sessionId', requireAuth, async (c) => {
    const { userId, teamId, sessionId, bot } = await ownBot(c)
    const input = await body(c, setBody)

    if (input.reserved) {
      if (!deps.enabled() && bot.reservedFromBots !== true) throw unavailable()
      if (bot.reservedFromBots !== true)
        throw new AppError(
          409,
          'reserved_bot_creation_only',
          'A Bot that already exists cannot be made reserved. Only a new Bot is created that way.',
        )
    } else if (!input.confirmRelease) {
      throw new AppError(
        400,
        'confirmation_required',
        'Confirm the release: it opens this Bot to the others again.',
      )
    }
    // A confirmation changes nothing, so it writes nothing: it could undo a release made meanwhile.
    if (input.reserved) return c.json({ reserved: true })
    await agentConversations().updateOne(
      { sessionId, userId, teamId, reservedFromBots: true },
      { $unset: { reservedFromBots: '' } },
    )
    await clearReservedMarks(sessionId)
    logEvent('info', 'agent.reserved_bot.changed', {
      user_id: userId,
      team_id: teamId,
      session_id: sessionId,
      reserved: false,
    })

    return c.json({ reserved: false })
  })

  routes.get('/archived', requireAuth, async (c) => {
    const { userId, teamId } = await person(c)
    const rows = await agentConversations()
      .find(
        { teamId, userId, reservedFromBots: true, archivedAt: { $exists: true } },
        {
          projection: { sessionId: 1, title: 1, avatar: 1, archivedAt: 1 },
          sort: { archivedAt: -1 },
        },
      )
      .limit(100)
      .toArray()

    return c.json({
      bots: rows.map((row) => ({
        sessionId: row.sessionId,
        title: row.title,
        ...(row.avatar ? { avatar: row.avatar } : {}),
        archivedAt: row.archivedAt,
      })),
    })
  })

  routes.post('/oincognito/preview', requireAuth, async (c) => {
    if (!deps.enabled()) throw unavailable()
    const { userId, teamId } = await person(c)
    const input = await body(c, provisionBody)
    const sessionId = oincognitoSessionId(teamId, userId)
    const existing = await agentConversations().findOne(
      { sessionId, userId, teamId },
      { projection: { sessionId: 1 } },
    )

    return c.json({
      plan: oincognitoPlan(input.locale),
      exists: Boolean(existing),
      sessionId: existing ? sessionId : null,
    })
  })

  routes.post('/oincognito', requireAuth, async (c) => {
    if (!deps.enabled()) throw unavailable()
    const { userId, teamId } = await person(c)
    const input = await body(c, provisionBody)
    const result = await provisionOIncognito(
      { teamId, userId, locale: input.locale },
      (sessionId, plan) => deps.makeBot(c, teamId, sessionId, plan),
    )

    logEvent('info', 'agent.reserved_bot.oincognito', {
      user_id: userId,
      team_id: teamId,
      created: result.created,
    })

    return c.json(result, result.created ? 201 : 200)
  })

  return routes
}
