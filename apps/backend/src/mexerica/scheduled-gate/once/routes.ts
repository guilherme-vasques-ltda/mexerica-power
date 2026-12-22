// One-time checks (MEP-1554), mounted at /teams/:teamId/mexerica-home/scheduled-checks: each person
// schedules, accepts, cancels and sees their own. A Bot's or a task's token is refused here; a Bot
// proposes with its tool.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'
import { agentCallerOf } from '@/mexerica/trigger-guard'
import { jsonObjectBody } from '@/routes/agent-triggers/shared'

import { approveCheck, cancelCheck, createCheck, listChecks } from './service'

import type { ScheduledCheck } from './store'

export function presentCheck(row: ScheduledCheck) {
  return {
    id: row._id.toHexString(),
    sessionId: row.sessionId,
    createdBy: row.createdBy,
    label: row.label,
    kind: row.gate.kind,
    http:
      row.gate.kind === 'http'
        ? {
            url: row.gate.url,
            method: row.gate.method ?? 'GET',
            expectStatus: row.gate.expectStatus ?? 200,
            expectBodyContains: row.gate.expectBodyContains ?? null,
          }
        : null,
    dueAt: row.dueAt.toISOString(),
    status: row.status,
    outcome: row.result?.outcome ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

export type CheckRouteDeps = {
  list: typeof listChecks
  create: typeof createCheck
  approve: typeof approveCheck
  cancel: typeof cancelCheck
}

const liveDeps: CheckRouteDeps = {
  list: listChecks,
  create: createCheck,
  approve: approveCheck,
  cancel: cancelCheck,
}

export function createScheduledCheckRoutes(deps: Partial<CheckRouteDeps> = {}) {
  const { list, create, approve, cancel } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: { userId: string; teamId: string } }>()
  const owner = (c: { get: (key: 'userId' | 'teamId') => string }) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
  })

  app.use('*', async (c, next) => {
    if (agentCallerOf(c as never).agentCaller)
      throw new AppError(
        403,
        'scheduled_check_needs_owner',
        'Only the person can manage one-time checks, in the app',
      )
    await next()
  })

  app.get('/', async (c) => c.json({ checks: (await list(owner(c))).map(presentCheck) }))

  app.post('/', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const body = await jsonObjectBody(c)

    if (typeof body.sessionId !== 'string' || !body.sessionId)
      throw new AppError(400, 'invalid_request', 'sessionId is required')
    // The consent is the person's own words in this request, never assumed from who sent it.
    if (body.ownerConsent !== true)
      throw new AppError(403, 'gate_owner_consent_required', 'ownerConsent: true is required')
    const row = await create({
      ...owner(c),
      sessionId: body.sessionId,
      agentCaller: false,
      request: { label: body.label, dueAt: body.dueAt, check: body.check },
    })

    return c.json(presentCheck(row), 201)
  })

  app.post('/:checkId/approve', async (c) =>
    c.json(presentCheck(await approve(owner(c), c.req.param('checkId')))),
  )

  app.delete('/:checkId', async (c) =>
    c.json(presentCheck(await cancel(owner(c), c.req.param('checkId')))),
  )

  return app
}
