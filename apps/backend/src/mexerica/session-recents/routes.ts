// Synced recent sessions routes (MEP-886), mounted under /agent.
// Keeps each member's recently opened sessions per team while rechecking read access on every
// read, write, delete, and initial local-history import, and returning a monotonic revision.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'
import { parseWithSchema } from '@/routes/agent/api-route'
import { normalizeOptionalTeamId, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import {
  MAX_SESSION_RECENTS,
  getStoredSessionRecents,
  importSessionRecents,
  readableSessionIds,
  recordSessionRecent,
  removeSessionRecents,
} from './store'

import type { SessionRecentsState } from './store'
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
  getStored: (userId: string, teamId: string) => Promise<SessionRecentsState>
  record: (
    userId: string,
    teamId: string,
    visit: { sessionId: string; openedAt: number },
  ) => Promise<SessionRecentsState>
  importRecents: (
    userId: string,
    teamId: string,
    incoming: readonly { sessionId: string; openedAt: number }[],
    pruneIds?: readonly string[],
  ) => Promise<SessionRecentsState>
  remove: (
    userId: string,
    teamId: string,
    sessionIds: readonly string[],
  ) => Promise<SessionRecentsState>
  readable: typeof readableSessionIds
  now: () => number
}

const liveDeps: SessionRecentsDeps = {
  resolveTeam: resolveVerifiedTeamId,
  getStored: (userId, teamId) => getStoredSessionRecents(userId, teamId),
  record: (userId, teamId, visit) => recordSessionRecent(userId, teamId, visit),
  importRecents: (userId, teamId, incoming, pruneIds) =>
    importSessionRecents(userId, teamId, incoming, pruneIds),
  remove: (userId, teamId, sessionIds) => removeSessionRecents(userId, teamId, sessionIds),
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

export function createSessionRecentsRoutes(deps: Partial<SessionRecentsDeps> = {}) {
  const { resolveTeam, getStored, record, importRecents, remove, readable, now } = {
    ...liveDeps,
    ...deps,
  }
  const app = new Hono<{ Variables: AuthVariables }>()

  /**
   * Filters `state.visits` to sessions currently readable by `userId` in `teamId` and atomically
   * prunes any revoked/deleted IDs without clobbering concurrent writes.
   */
  async function sanitizeState(
    userId: string,
    teamId: string,
    state: SessionRecentsState,
    knownReadable?: ReadonlySet<string>,
  ): Promise<SessionRecentsState> {
    if (state.visits.length === 0) return { visits: [], revision: state.revision }
    const unchecked = state.visits
      .map((visit) => visit.sessionId)
      .filter((id) => !knownReadable?.has(id))
    const checked = unchecked.length > 0 ? await readable(userId, teamId, unchecked) : new Set()
    const isAllowed = (id: string) => (knownReadable?.has(id) ?? false) || checked.has(id)
    const revokedIds = state.visits
      .filter((visit) => !isAllowed(visit.sessionId))
      .map((visit) => visit.sessionId)

    if (revokedIds.length === 0) {
      return {
        visits: state.visits.slice(0, MAX_SESSION_RECENTS),
        revision: state.revision,
      }
    }
    const pruned = await remove(userId, teamId, revokedIds)
    const extraIds = pruned.visits
      .map((visit) => visit.sessionId)
      .filter((id) => !isAllowed(id) && !revokedIds.includes(id))
    const extraAllowed = extraIds.length > 0 ? await readable(userId, teamId, extraIds) : new Set()

    return {
      visits: pruned.visits
        .filter((visit) => isAllowed(visit.sessionId) || extraAllowed.has(visit.sessionId))
        .slice(0, MAX_SESSION_RECENTS),
      revision: pruned.revision,
    }
  }

  app.get(RECENTS_PATH, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const teamId = await requireVerifiedTeamId(c, c.req.query('teamId'), resolveTeam)
    const stored = await getStored(userId, teamId)
    const clean = await sanitizeState(userId, teamId, stored)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json(clean)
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
    const saved = await record(userId, teamId, {
      sessionId: body.sessionId,
      openedAt: clampOpenedAt(body.openedAt, now()),
    })
    const clean = await sanitizeState(userId, teamId, saved, allowedIds)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json(clean)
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
      ...stored.visits.map((visit) => visit.sessionId),
      ...normalizedIncoming.map((visit) => visit.sessionId),
    ]
    const allowedIds = await readable(userId, teamId, allIds)
    const revokedStoredIds = stored.visits
      .filter((visit) => !allowedIds.has(visit.sessionId))
      .map((visit) => visit.sessionId)
    const allowedIncoming = normalizedIncoming.filter((visit) => allowedIds.has(visit.sessionId))
    const merged = await importRecents(userId, teamId, allowedIncoming, revokedStoredIds)
    const clean = await sanitizeState(userId, teamId, merged, allowedIds)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json(clean)
  })

  app.delete(`${RECENTS_PATH}/:sessionId`, async (c) => {
    personOnly(c)
    const userId = c.get('userId')
    const teamId = await requireVerifiedTeamId(c, c.req.query('teamId'), resolveTeam)
    const sessionId = c.req.param('sessionId').trim()

    if (!sessionId || sessionId.length > 200) {
      throw new AppError(400, 'invalid_request', 'sessionId is required')
    }
    const updated = await remove(userId, teamId, [sessionId])
    const clean = await sanitizeState(userId, teamId, updated)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json(clean)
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
    const updated = await remove(userId, teamId, sessionIds)
    const clean = await sanitizeState(userId, teamId, updated)

    c.header(CACHE_CONTROL, 'no-store')

    return c.json(clean)
  })

  return app
}
