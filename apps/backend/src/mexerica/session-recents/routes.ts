// Synced recent sessions routes (MEP-886), mounted under /agent.
// Keeps each member's recently opened sessions per team while rechecking read access on every
// read, write, and initial local-history import.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'
import { parseWithSchema } from '@/routes/agent/api-route'
import { normalizeOptionalTeamId, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import {
  MAX_SESSION_RECENTS,
  getStoredSessionRecents,
  mergeSessionVisits,
  readableSessionIds,
  recordSessionRecent,
  removeSessionRecents,
  replaceStoredSessionRecents,
} from './store'

import type { SessionRecentVisit } from './store'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const MAX_IMPORT_VISITS = 20
const MAX_FORGET_IDS = 20
const FUTURE_DRIFT_MS = 60_000
const RECENTS_PATH = '/session-recents'
const CACHE_CONTROL = 'Cache-Control'

const sessionIdSchema = z.string().trim().min(1).max(200)
const openedAtSchema = z
  .number()
  .finite()
  .refine((value) => value >= 0, 'openedAt must be non-negative')

const recordBodySchema = z
  .object({
    teamId: z.string().trim().min(1),
    sessionId: sessionIdSchema,
    openedAt: openedAtSchema.optional(),
  })
  .strict()

const importBodySchema = z
  .object({
    teamId: z.string().trim().min(1),
    visits: z
      .array(
        z
          .object({
            sessionId: sessionIdSchema,
            openedAt: openedAtSchema,
          })
          .strict(),
      )
      .max(MAX_IMPORT_VISITS),
  })
  .strict()

export type SessionRecentsDeps = {
  resolveTeam: (
    c: Context<{ Variables: AuthVariables }>,
    candidate: string | undefined,
  ) => Promise<string | undefined>
  getStored: typeof getStoredSessionRecents
  replaceStored: typeof replaceStoredSessionRecents
  record: typeof recordSessionRecent
  remove: typeof removeSessionRecents
  readable: typeof readableSessionIds
  now: () => number
}

const liveDeps: SessionRecentsDeps = {
  resolveTeam: resolveVerifiedTeamId,
  getStored: getStoredSessionRecents,
  replaceStored: replaceStoredSessionRecents,
  record: recordSessionRecent,
  remove: removeSessionRecents,
  readable: readableSessionIds,
  now: () => Date.now(),
}

function personOnly(c: Context<{ Variables: AuthVariables }>) {
  const cliToken = c.get('cliToken')

  if (c.get('agentRun') || cliToken?.kind === 'agent' || cliToken?.botSessionId) {
    throw new AppError(403, 'forbidden', 'Only a signed-in person can access recent sessions')
  }
}

async function requireVerifiedTeamId(
  c: Context<{ Variables: AuthVariables }>,
  rawTeamId: string | undefined,
  resolveTeam: SessionRecentsDeps['resolveTeam'],
): Promise<string> {
  const requested = normalizeOptionalTeamId(rawTeamId)

  if (!requested) {
    throw new AppError(400, 'invalid_request', 'teamId is required')
  }
  if (!isTeamIdShape(requested)) {
    throw new AppError(400, 'invalid_request', 'teamId must be a valid team id')
  }
  const verified = await resolveTeam(c, requested)

  if (!verified) {
    throw new AppError(403, 'forbidden', 'You are not a member of this team')
  }

  return verified
}

function clampOpenedAt(openedAt: number | undefined, nowMs: number): number {
  if (openedAt === undefined) return nowMs
  const truncated = Math.trunc(openedAt)

  return truncated > nowMs + FUTURE_DRIFT_MS ? nowMs : truncated
}

function sameVisits(a: readonly SessionRecentVisit[], b: readonly SessionRecentVisit[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, at) => b[at]?.sessionId === item.sessionId && b[at].openedAt === item.openedAt)
  )
}

export function createSessionRecentsRoutes(deps: Partial<SessionRecentsDeps> = {}) {
  const { resolveTeam, getStored, replaceStored, record, remove, readable, now } = {
    ...liveDeps,
    ...deps,
  }
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get(RECENTS_PATH, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const teamId = await requireVerifiedTeamId(c, c.req.query('teamId'), resolveTeam)
    const stored = await getStored(userId, teamId)

    c.header(CACHE_CONTROL, 'no-store')
    if (stored.length === 0) return c.json({ visits: [] })
    const allowedIds = await readable(
      userId,
      teamId,
      stored.map((visit) => visit.sessionId),
    )
    const allowed = stored.filter((visit) => allowedIds.has(visit.sessionId))

    if (allowed.length !== stored.length) {
      await replaceStored(userId, teamId, allowed)
    }

    return c.json({ visits: allowed.slice(0, MAX_SESSION_RECENTS) })
  })

  app.post(RECENTS_PATH, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const body = parseWithSchema(
      recordBodySchema,
      await c.req.json().catch(() => null),
      'invalid_request',
    )
    const teamId = await requireVerifiedTeamId(c, body.teamId, resolveTeam)
    const allowedIds = await readable(userId, teamId, [body.sessionId])

    if (!allowedIds.has(body.sessionId)) {
      throw new AppError(404, 'not_found', 'Conversation not found')
    }
    const visits = await record(userId, teamId, {
      sessionId: body.sessionId,
      openedAt: clampOpenedAt(body.openedAt, now()),
    })

    c.header(CACHE_CONTROL, 'no-store')

    return c.json({ visits })
  })

  app.post(`${RECENTS_PATH}/import`, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const body = parseWithSchema(
      importBodySchema,
      await c.req.json().catch(() => null),
      'invalid_request',
    )
    const teamId = await requireVerifiedTeamId(c, body.teamId, resolveTeam)
    const nowMs = now()
    const stored = await getStored(userId, teamId)
    const normalizedIncoming = body.visits.map((visit) => ({
      sessionId: visit.sessionId,
      openedAt: clampOpenedAt(visit.openedAt, nowMs),
    }))
    const allIds = [
      ...stored.map((visit) => visit.sessionId),
      ...normalizedIncoming.map((visit) => visit.sessionId),
    ]
    const allowedIds = await readable(userId, teamId, allIds)
    const allowedStored = stored.filter((visit) => allowedIds.has(visit.sessionId))
    const allowedIncoming = normalizedIncoming.filter((visit) => allowedIds.has(visit.sessionId))
    const merged = mergeSessionVisits(allowedStored, allowedIncoming, MAX_SESSION_RECENTS)

    if (!sameVisits(merged, stored)) {
      await replaceStored(userId, teamId, merged)
    }
    c.header(CACHE_CONTROL, 'no-store')

    return c.json({ visits: merged })
  })

  app.delete(`${RECENTS_PATH}/:sessionId`, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const teamId = await requireVerifiedTeamId(c, c.req.query('teamId'), resolveTeam)
    const sessionId = c.req.param('sessionId').trim()

    if (!sessionId || sessionId.length > 200) {
      throw new AppError(400, 'invalid_request', 'sessionId is required')
    }
    const visits = await remove(userId, teamId, [sessionId])

    c.header(CACHE_CONTROL, 'no-store')

    return c.json({ visits })
  })

  app.delete(RECENTS_PATH, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const teamId = await requireVerifiedTeamId(c, c.req.query('teamId'), resolveTeam)
    const rawIds = c.req.queries('sessionId') ?? []
    const sessionIds = rawIds
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id.length <= 200)

    if (sessionIds.length === 0 || sessionIds.length > MAX_FORGET_IDS) {
      throw new AppError(
        400,
        'invalid_request',
        `Provide between 1 and ${String(MAX_FORGET_IDS)} sessionId query parameters`,
      )
    }
    const visits = await remove(userId, teamId, sessionIds)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json({ visits })
  })

  return app
}
