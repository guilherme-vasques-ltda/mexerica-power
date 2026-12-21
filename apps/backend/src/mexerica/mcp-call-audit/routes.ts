import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { ACCESS_PROJECTION, readsConversation } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { redisEnabled } from '@/lib/redis'
import { config } from '@/config'

import { mcpCallView, NATIVE_SERVER_LABELS } from './record'
import { mcpCallAudit } from './store'

import type { McpCallDoc } from './record'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

export const MCP_CALL_MAX_LIMIT = 100
const DEFAULT_LIMIT = 50
const SCAN_BATCH = 200
const MAX_SCAN_BATCHES = 10
const SERVER_ID = /^[A-Za-z0-9_-]{1,128}$/u

const mongoFind = (filter: Record<string, unknown>, batch: number) =>
  mcpCallAudit().find(filter).sort({ _id: -1 }).limit(batch).toArray()

/** The team's own names for the external servers among `serverIds`; a removed server has none. */
async function teamServerLabels(teamId: string, serverIds: string[]) {
  const labels = new Map<string, string>()
  const objectIds = serverIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id))

  if (objectIds.length === 0) return labels
  const docs = await teamMcpServers()
    .find({ _id: { $in: objectIds }, teamId }, { projection: { name: 1 } })
    .toArray()

  for (const doc of docs) labels.set(doc._id.toHexString(), doc.name)

  return labels
}

export type McpCallReaderDeps = {
  /** The reader's current role in the team, checked on every request; null when not a member. */
  membership?: (viewerId: string, teamId: string) => Promise<{ role?: string } | null>
  /** False when the shared write limit cannot hold (no Redis): the audit is unavailable. */
  available?: () => boolean
  /** Whether the audit is on; off, the routes answer as if they did not exist. */
  enabled?: () => boolean
  serverLabels?: (teamId: string, serverIds: string[]) => Promise<Map<string, string>>
  /** Signs the caller in (`requireAuth`). */
  authenticate: MiddlewareHandler
  verifyTeamId: (
    c: Context<{ Variables: AuthVariables }>,
    candidate: string | undefined,
  ) => Promise<string | undefined>
  /** The sessions among `sessionIds` this reader may see; the Audit's own conversation policy. */
  findCalls?: (filter: Record<string, unknown>, batch: number) => Promise<McpCallDoc[]>
  visibleSessions?: (sessionIds: string[], viewerId: string, teamId: string) => Promise<Set<string>>
}

/**
 * A call is visible when its session's conversation is one the reader may read (their own, or
 * shared with them). A Bot belongs to its owner alone, so its calls follow. A session with no
 * conversation left is hidden: nobody can show it is theirs.
 */
export async function visibleSessionIds(sessionIds: string[], viewerId: string, teamId: string) {
  if (sessionIds.length === 0) return new Set<string>()
  const docs = await agentConversations()
    .find(
      { sessionId: { $in: sessionIds }, teamId },
      { projection: { sessionId: 1, ...ACCESS_PROJECTION } },
    )
    .toArray()

  return new Set(docs.filter((doc) => readsConversation(doc, viewerId)).map((doc) => doc.sessionId))
}

function parseLimit(raw: string | undefined) {
  if (!raw) return DEFAULT_LIMIT
  const value = Number(raw)

  if (!Number.isInteger(value) || value < 1)
    throw new AppError(400, 'invalid_request', 'Invalid limit')

  return Math.min(value, MCP_CALL_MAX_LIMIT)
}

export function createMcpCallAuditRoutes(deps: McpCallReaderDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const verify = deps.verifyTeamId
  const findCalls = deps.findCalls ?? mongoFind
  const visible = deps.visibleSessions ?? visibleSessionIds
  const labelsFor = deps.serverLabels ?? teamServerLabels
  const membership = deps.membership ?? getTeamMembership
  const available = deps.available ?? (() => redisEnabled())
  const enabled = deps.enabled ?? (() => config.mexericaMcpCallAudit.enabled)

  app.use('*', deps.authenticate)
  app.use('*', async (c, next) => {
    if (!enabled()) return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404)
    if (!available())
      return c.json({ error: { code: 'unavailable', message: 'Audit unavailable' } }, 503)
    await next()
  })

  app.get('/calls', async (c) => {
    const viewerId = c.get('userId')
    const teamId = await verify(c, c.req.query('teamId'))

    if (!teamId) throw new AppError(403, 'forbidden', 'Not a member of this team')
    const member = await membership(viewerId, teamId)

    if (!member) throw new AppError(403, 'forbidden', 'Not a member of this team')
    const limit = parseLimit(c.req.query('limit'))
    const serverId = c.req.query('serverId')
    const since = c.req.query('since')
    const afterId = c.req.query('afterId')
    const filter: Record<string, unknown> = { teamId, expiresAt: { $gt: new Date() } }

    if (serverId) {
      if (!SERVER_ID.test(serverId)) throw new AppError(400, 'invalid_request', 'Invalid serverId')
      filter.serverId = serverId
    }
    if (c.req.query('failuresOnly') === 'true') filter.status = { $ne: 'ok' }
    if (since) {
      const date = new Date(since)

      if (Number.isNaN(date.getTime())) throw new AppError(400, 'invalid_request', 'Invalid since')
      filter.startedAt = { $gte: date }
    }
    if (afterId && !ObjectId.isValid(afterId))
      throw new AppError(400, 'invalid_request', 'Invalid afterId')
    const base = filter
    const rows: McpCallDoc[] = []
    let cursor = afterId ? new ObjectId(afterId) : undefined
    let lastShown: ObjectId | undefined
    let exhausted = false

    for (let batch = 0; batch < MAX_SCAN_BATCHES && rows.length < limit && !exhausted; batch++) {
      const docs = await findCalls(cursor ? { ...base, _id: { $lt: cursor } } : base, SCAN_BATCH)

      exhausted = docs.length < SCAN_BATCH
      const seen = await visible([...new Set(docs.map((doc) => doc.sessionId))], viewerId, teamId)

      for (const doc of docs) {
        cursor = doc._id
        if (!seen.has(doc.sessionId)) continue
        rows.push(doc)
        lastShown = doc._id
        if (rows.length === limit) break
      }
    }
    const incomplete = rows.length < limit && !exhausted
    const named = member.role === 'ADMINISTRATOR'
    const labels = await labelsFor(
      teamId,
      named
        ? [
            ...new Set(
              rows.filter((doc) => doc.serverKind === 'external').map((doc) => doc.serverId),
            ),
          ]
        : [],
    )

    return c.json({
      calls: rows.flatMap(
        (doc) =>
          mcpCallView(
            doc,
            doc.serverKind === 'native'
              ? (NATIVE_SERVER_LABELS[doc.serverId] ?? null)
              : (labels.get(doc.serverId) ?? null),
          ) ?? [],
      ),
      nextCursor: rows.length === limit && lastShown ? lastShown.toHexString() : null,
      ...(incomplete ? { incomplete: true } : {}),
    })
  })

  return app
}
