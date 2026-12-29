// The specialists that stay out of every list, announced on /mexerica-specialists/capabilities; an old
// server answers 404 and the apps show nothing of them. Only the person, signed in, reaches these
// routes: Berga calls a specialist with its own tool.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/berga/guard'
import { analyzeSpace, keepCleanup, maintenanceDeps } from '@/mexerica/specialists/maintenance'
import { diskCleanup } from '@/mexerica/specialists/report'
import { requireAuth } from '@/middleware/auth/core'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import type { MaintenanceDeps } from '@/mexerica/specialists/maintenance'
import type { SpecialistCleanup, SpecialistRun } from '@/mexerica/specialists/store'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

const setBody = z.object({ on: z.boolean() }).strict()
const analyzeBody = z
  .object({ deviceId: z.string().min(1).max(200), scan: z.number().int().nonnegative().optional() })
  .strict()

const cleanupBody = diskCleanup.extend({ deviceId: z.string().min(1).max(200) }).strict()

const shownCleanup = ({ _id, device, cleanup, at }: SpecialistCleanup) => ({
  id: _id.toHexString(),
  device,
  ...cleanup,
  at: at.toISOString(),
})

const shown = ({ _id, askedBy, device, report, at }: SpecialistRun) => ({
  id: _id.toHexString(),
  askedBy,
  device,
  report,
  at: at.toISOString(),
})

async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return parsed.data
}

export function createSpecialistRoutes(deps: MaintenanceDeps = maintenanceDeps) {
  const routes = new Hono<{ Variables: AuthVariables }>()
  const available = () => {
    if (!deps.enabled())
      throw new AppError(404, 'mexerica_maintenance_disabled', 'This server does not support this')
  }
  const person = async (c: Ctx) => {
    c.header('Cache-Control', 'no-store')
    available()
    if (isAgentCaller(c)) throw new AppError(404, 'not_found', 'Not found')
    const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

    if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

    return { userId: c.get('userId'), teamId }
  }

  routes.get('/capabilities', requireAuth, (c) => {
    available()

    return c.json({ maintenance: 1, ...(deps.cleanup() ? { cleanup: 1 } : {}) })
  })

  routes.get('/maintenance', requireAuth, async (c) => {
    const scope = await person(c)
    const [on, runs, cleanups] = await Promise.all([
      deps.store.isOn(scope.userId, 'maintenance'),
      deps.store.list(scope, 'maintenance'),
      deps.store.listCleanups(scope, 'maintenance'),
    ])

    return c.json({ on, runs: runs.map(shown), cleanups: cleanups.map(shownCleanup) })
  })

  routes.put('/maintenance', requireAuth, async (c) => {
    const { userId } = await person(c)
    const { on } = await body(c, setBody)

    await deps.store.setOn(userId, 'maintenance', on)

    return c.json({ on })
  })

  routes.post('/maintenance/analyses', requireAuth, async (c) => {
    const scope = await person(c)
    const { deviceId, scan } = await body(c, analyzeBody)

    return c.json(shown(await analyzeSpace(scope, deviceId, 'person', scan, deps)), 201)
  })

  routes.post('/maintenance/cleanups', requireAuth, async (c) => {
    const scope = await person(c)
    const { deviceId, ...cleanup } = await body(c, cleanupBody)

    return c.json(shownCleanup(await keepCleanup(scope, deviceId, cleanup, deps)), 201)
  })

  return routes
}
