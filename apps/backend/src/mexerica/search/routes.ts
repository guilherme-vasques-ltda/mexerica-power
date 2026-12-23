// Original clean-room implementation for Mexerica (MEP-898).
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isTeamIdShape } from '@/lib/team-id'
import { requireAuth } from '@/middleware/auth'

import { personOnly } from '../bot-storage/http'

import { storedFileLink } from './file-text'
import { searchMemoryList } from './memories'
import { MAX_CURSOR_LENGTH, MAX_QUERY_CHARS } from './query-sanitize'
import { searchTeamMessages } from './service'

import type { MemorySearchResponse } from './memories'
import type { MessageSearchQuery, MessageSearchResponse } from './types'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 50

const memoryQuery = z.string().trim().min(2).max(MAX_QUERY_CHARS)

const querySchema = z.object({
  teamId: z.string().trim().min(1),
  q: z.string().trim().min(1).max(MAX_QUERY_CHARS),
  ownerId: z.string().trim().optional(),
  match: z.enum(['all', 'message', 'attachment']).default('all'),
  archived: z.enum(['exclude', 'include', 'only']).default('exclude'),
  inFiles: z.enum(['0', '1']).optional(),
  limit: z.string().optional(),
  cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
})

const fileQuery = z.object({
  teamId: z.string().refine(isTeamIdShape),
  sessionId: z.string().min(1).max(200),
  fileId: z.string().regex(/^[a-f\d]{24}$/u),
})

export type MessageSearchRouteDeps = {
  /** Whether this server searches inside files. */
  offersFiles?: () => boolean
  storedFile?: typeof storedFileLink
  search?: (query: MessageSearchQuery) => Promise<MessageSearchResponse>
  searchMemories?: (
    viewer: { userId: string; teamId: string },
    query: string,
  ) => Promise<MemorySearchResponse>
  /** How the route layer verifies the asked team (`resolveVerifiedTeamId`). */
  verifyTeamId: (
    c: Context<{ Variables: AuthVariables }>,
    candidate: string | undefined,
  ) => Promise<string | undefined>
}

function parseLimit(raw: string | undefined): number {
  if (raw == null || raw === '') return DEFAULT_LIMIT
  const parsed = Number(raw)

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw new AppError(400, 'invalid_request', 'limit must be an integer between 1 and 50')
  }

  return parsed
}

export function createMessageSearchRoutes(deps: MessageSearchRouteDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth)

  app.get('/messages', async (c) => {
    const optionalQuery = (name: string) => {
      const value = c.req.query(name)

      return value && value.length > 0 ? value : undefined
    }
    const parsed = querySchema.safeParse({
      teamId: c.req.query('teamId'),
      q: c.req.query('q'),
      ownerId: optionalQuery('ownerId'),
      match: optionalQuery('match'),
      archived: optionalQuery('archived'),
      inFiles: optionalQuery('inFiles'),
      limit: c.req.query('limit'),
      cursor: optionalQuery('cursor'),
    })

    if (!parsed.success) {
      throw new AppError(400, 'invalid_request', 'Invalid message search parameters')
    }

    const { teamId: requestedTeamId, q, ownerId, match, archived, cursor } = parsed.data

    if (!isTeamIdShape(requestedTeamId)) {
      throw new AppError(400, 'invalid_request', 'teamId must be a valid team id')
    }
    if (ownerId && !isTeamIdShape(ownerId)) {
      throw new AppError(400, 'invalid_request', 'ownerId must be a valid user id')
    }

    const verify = deps.verifyTeamId
    const teamId = await verify(c, requestedTeamId)

    if (!teamId) {
      throw new AppError(403, 'forbidden', 'You are not a member of this team')
    }

    const limit = parseLimit(parsed.data.limit)
    const runSearch = deps.search ?? searchTeamMessages
    const offersFiles = (deps.offersFiles ?? (() => config.mexericaSearch.inFiles))()
    const result = await runSearch({
      teamId,
      viewerUserId: c.get('userId'),
      q,
      ownerId,
      match,
      archived,
      ...(offersFiles && parsed.data.inFiles === '1' ? { inFiles: true } : {}),
      limit,
      cursor,
    })

    c.header('Cache-Control', 'no-store')

    // An app offers the option only when the server announces it here.
    return c.json(offersFiles ? { files: { unread: [] }, ...result } : result)
  })

  app.get('/file', async (c) => {
    personOnly(c)
    const asked = fileQuery.safeParse(c.req.query())

    if (!asked.success) throw new AppError(400, 'invalid_request', 'Invalid file parameters')
    const { teamId: requested, sessionId, fileId } = asked.data
    const teamId = await deps.verifyTeamId(c, requested)

    if (!teamId) throw new AppError(403, 'forbidden', 'You are not a member of this team')
    c.header('Cache-Control', 'no-store')

    return c.json(
      await (deps.storedFile ?? storedFileLink)({
        teamId,
        sessionId,
        fileId,
        viewerUserId: c.get('userId'),
      }),
    )
  })

  app.get('/memories', async (c) => {
    personOnly(c)
    const asked = c.req.query('teamId')
    const query = memoryQuery.safeParse(c.req.query('q'))

    if (!asked || !isTeamIdShape(asked) || !query.success)
      throw new AppError(400, 'invalid_request', 'Invalid memory search parameters')
    const teamId = await deps.verifyTeamId(c, asked)

    if (!teamId) throw new AppError(403, 'forbidden', 'You are not a member of this team')
    c.header('Cache-Control', 'no-store')

    return c.json(
      await (deps.searchMemories ?? searchMemoryList)(
        { teamId, userId: c.get('userId') },
        query.data,
      ),
    )
  })

  return app
}
