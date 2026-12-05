import { Hono } from 'hono'
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { requireTeamRole } from '@/middleware/auth/core'
import { zv } from '@/lib/validate'

import { toolkitSlug } from './composio-catalog'

import type { Catalog } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ObjectId } from 'mongodb'

export type SetupRequest = {
  _id?: ObjectId
  teamId: string
  userId: string
  toolkit: string
  requestedAt: Date
}

export const MAX_SETUP_REQUESTS_PER_MEMBER = 20
const MAX_LISTED = 500

const requests = () => db().collection<SetupRequest>('mexerica_composio_setup_requests')
let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    requests().createIndex({ userId: 1, toolkit: 1 }, { unique: true }),
    requests().createIndex({ teamId: 1, requestedAt: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

const limitReached = () =>
  new AppError(409, 'composio_setup_request_limit', 'Too many setup requests')

/** One request per person and service, a fixed number per person, no free text. */
export async function requestSetup(args: { teamId: string; userId: string; toolkit: string }) {
  await ready()
  const { teamId, userId, toolkit } = args

  if (await requests().findOne({ userId, toolkit }, { projection: { _id: 1 } })) {
    return { created: false }
  }
  if ((await requests().countDocuments({ userId })) >= MAX_SETUP_REQUESTS_PER_MEMBER) {
    throw limitReached()
  }
  let inserted: ObjectId
  try {
    inserted = (await requests().insertOne({ teamId, userId, toolkit, requestedAt: new Date() }))
      .insertedId
  } catch (error) {
    if (isDuplicateKey(error)) return { created: false }
    throw error
  }
  // Parallel requests can all pass the count above: the last ones back out.
  if ((await requests().countDocuments({ userId })) > MAX_SETUP_REQUESTS_PER_MEMBER) {
    await requests().deleteOne({ _id: inserted })
    throw limitReached()
  }

  return { created: true }
}

export async function listSetupRequests(teamId: string) {
  await ready()
  const rows = await requests()
    .find({ teamId })
    .sort({ requestedAt: 1, _id: 1 })
    .limit(MAX_LISTED)
    .toArray()

  return rows.map((row) => ({
    toolkit: row.toolkit,
    requestedBy: row.userId,
    requestedAt: row.requestedAt.toISOString(),
  }))
}

export async function requestedToolkits(userId: string, toolkits: string[]) {
  if (toolkits.length === 0) return new Set<string>()
  const rows = await requests()
    .find({ userId, toolkit: { $in: toolkits } }, { projection: { toolkit: 1 } })
    .toArray()

  return new Set(rows.map((row) => row.toolkit))
}

export const deleteSetupRequestsOf = (userId: string) => requests().deleteMany({ userId })

const body = z.strictObject({ toolkit: toolkitSlug })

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

  app.get('/', requireTeamRole('ADMINISTRATOR'), async (c) =>
    c.json({ version: 1 as const, requests: await listSetupRequests(c.get('teamId')) }),
  )

  return app
}
