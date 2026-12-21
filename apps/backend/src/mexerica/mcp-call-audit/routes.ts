import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { readableConversationScope } from '@/lib/agent/db/access'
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
const SERVER_ID = /^[A-Za-z0-9_-]{1,128}$/u

/**
 * The calls this reader may see, filtered inside the query: each call is kept only when its
 * session's conversation is one the reader may read (their own, or shared with them; a Bot is its
 * owner's alone). The page, its cursor and the end of the list therefore depend on visible rows
 * alone. The sort rides the page index; the lookup and the limit follow it, so the scan stops at
 * the limit.
 */
export function visibleCallsPipeline(
  filter: Record<string, unknown>,
  viewerId: string,
  teamId: string,
  limit: number,
) {
  return [
    { $match: filter },
    { $sort: { _id: -1 } },
    {
      $lookup: {
        from: 'agent_conversations',
        let: { session: '$sessionId' },
        pipeline: [
          {
            $match: readableConversationScope(
              { $expr: { $eq: ['$sessionId', '$$session'] } },
              viewerId,
              teamId,
            ),
          },
          { $limit: 1 },
          { $project: { _id: 1 } },
        ],
        as: 'readable',
      },
    },
    { $match: { 'readable.0': { $exists: true } } },
    { $limit: limit },
    { $project: { readable: 0 } },
  ]
}

const mongoVisible = (
  filter: Record<string, unknown>,
  viewerId: string,
  teamId: string,
  limit: number,
) =>
  mcpCallAudit()
    .aggregate<McpCallDoc>(visibleCallsPipeline(filter, viewerId, teamId, limit))
    .toArray()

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
  /** The newest calls matching `filter` this reader may see, at most `limit`. */
  findVisible?: (
    filter: Record<string, unknown>,
    viewerId: string,
    teamId: string,
    limit: number,
  ) => Promise<McpCallDoc[]>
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
  const findVisible = deps.findVisible ?? mongoVisible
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
    if (afterId) filter._id = { $lt: new ObjectId(afterId) }
    const rows = await findVisible(filter, viewerId, teamId, limit)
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
      nextCursor: rows.length === limit ? rows[rows.length - 1]!._id.toHexString() : null,
    })
  })

  return app
}
