import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { requireTeamRole } from '@/middleware/auth/core'
import { zv } from '@/lib/validate'

import { toolkitSlug } from './composio-catalog'
import { withMemberLock } from './composio-connection-slots'
import { normalizeId } from './composio-departure-marks'
import { canonicalIds } from './composio-id-case'

import type { Catalog } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

export type SetupRequest = {
  _id?: ObjectId
  teamId: string
  userId: string
  toolkit: string
  requestedAt: Date
}

export const MAX_SETUP_REQUESTS_PER_MEMBER = 20
const PAGE_SIZE = 100

const requests = () => db().collection<SetupRequest>('mexerica_composio_setup_requests')
let indexes: Promise<unknown> | undefined

const INDEX_NOT_FOUND = [26, 27]

/** The first shape of this collection was unique per person and service, which a second team would break. */
export async function ensureSetupRequestIndexes() {
  await requests()
    .dropIndex('userId_1_toolkit_1')
    .catch((error: unknown) => {
      if (!INDEX_NOT_FOUND.includes((error as { code?: number } | null)?.code ?? 0)) throw error
    })
  await Promise.all([
    requests().createIndex({ userId: 1, teamId: 1, toolkit: 1 }, { unique: true }),
    requests().createIndex({ teamId: 1, _id: 1 }),
  ])
}

function ready() {
  indexes ??= Promise.all([ensureSetupRequestIndexes(), canonicalIds()]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const limitReached = () =>
  new AppError(409, 'composio_setup_request_limit', 'Too many setup requests')

/**
 * One request per person, team and service; a fixed number per person; no free text. Counted and
 * written under the member's lock, so parallel asks cannot pass the ceiling and a removed person
 * gets nothing new.
 */
export async function requestSetup(args: { teamId: string; userId: string; toolkit: string }) {
  await ready()
  const { teamId, userId, toolkit } = args
  let created = false

  await withMemberLock(userId, async (session) => {
    if (
      await requests().findOne({ userId, teamId, toolkit }, { projection: { _id: 1 }, session })
    ) {
      created = false

      return
    }
    if (
      (await requests().countDocuments({ userId }, { session })) >= MAX_SETUP_REQUESTS_PER_MEMBER
    ) {
      throw limitReached()
    }
    await requests().insertOne({ teamId, userId, toolkit, requestedAt: new Date() }, { session })
    created = true
  }).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'composio_connection_not_found') {
      throw new AppError(404, 'composio_setup_member_removed', 'This account was removed')
    }
    throw error
  })

  return { created }
}

export async function listSetupRequests(teamId: string, after?: string) {
  await ready()
  const rows = await requests()
    .find({ teamId, ...(after ? { _id: { $gt: new ObjectId(after) } } : {}) })
    .sort({ _id: 1 })
    .limit(PAGE_SIZE + 1)
    .toArray()
  const page = rows.slice(0, PAGE_SIZE)
  const last = page.at(-1)

  return {
    requests: page.map((row) => ({
      toolkit: row.toolkit,
      requestedBy: row.userId,
      requestedAt: row.requestedAt.toISOString(),
    })),
    nextCursor: rows.length > PAGE_SIZE && last?._id ? last._id.toHexString() : null,
  }
}

export async function requestedToolkits(userId: string, teamId: string, toolkits: string[]) {
  if (toolkits.length === 0) return new Set<string>()
  const rows = await requests()
    .find({ userId, teamId, toolkit: { $in: toolkits } }, { projection: { toolkit: 1 } })
    .toArray()

  return new Set(rows.map((row) => row.toolkit))
}

export const deleteSetupRequestsOf = (userId: string) =>
  requests().deleteMany({ userId: normalizeId(userId) })

const body = z.strictObject({ toolkit: toolkitSlug })
const listQuery = z.strictObject({
  cursor: z
    .string()
    .regex(/^[0-9a-f]{24}$/u)
    .optional(),
})

/** Mounted under the member's connection routes, which already require a signed-in member. */
export function createSetupRequestRoutes(deps: { catalog: Catalog; enabled: () => boolean }) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', async (c, next) => {
    if (!deps.enabled()) {
      throw new AppError(
        404,
        'composio_setup_requests_disabled',
        'Setup requests are not available',
      )
    }
    await next()
  })

  app.post('/', zv('json', body), async (c) => {
    const { toolkit } = c.req.valid('json')
    const service = await deps.catalog.findService(toolkit)

    if (service.authState !== 'needs_setup') {
      throw new AppError(409, 'composio_setup_not_needed', 'This service does not need setup')
    }
    const result = await requestSetup({
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      toolkit,
    })

    return c.json({ version: 1 as const, toolkit, requested: true as const, ...result })
  })

  app.get('/', requireTeamRole('ADMINISTRATOR'), zv('query', listQuery), async (c) =>
    c.json({
      version: 1 as const,
      ...(await listSetupRequests(c.get('teamId'), c.req.valid('query').cursor)),
    }),
  )

  return app
}
