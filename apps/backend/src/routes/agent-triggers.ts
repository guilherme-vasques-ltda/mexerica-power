import { Hono } from 'hono'

import { readTriggerHistory } from '@/lib/agent/trigger-history'
import { listTriggers } from '@/lib/agent/trigger-service'
import { triggerHistoryResponseSchema } from '@/lib/api/trigger-history'
import { redisEnabled } from '@/lib/redis'
import { requireAuth } from '@/middleware/auth'
import { createReadyRoutine } from '@/mexerica/calendar-routines/create'
import { registerTriggerItemRoutes } from '@/routes/agent-triggers/items'
import { jsonObjectBody, triggerActor, withClient } from '@/routes/agent-triggers/shared'

import type { AuthVariables } from '@/middleware/auth'

// Thin HTTP shells over lib/agent/trigger-service.ts — the service owns
// validation, secrets, scheduling, rollback, and quota so the agent tools and
// automation callers behave identically to this UI-facing surface.
export const agentTriggersRoutes = new Hono<{ Variables: AuthVariables }>()

agentTriggersRoutes.use('*', async (c, next) => {
  // The canonical router is mounted both at /agent/triggers (ordinary user
  // sessions) and /teams/:teamId/agent-triggers (already authenticated by the
  // team router, including conversation principals).
  if (c.get('userId')) return next()

  return requireAuth(c, next)
})

// Scheduler status — UI uses this to warn users that creating a cron trigger
// won't auto-fire when Redis isn't configured (no BullMQ backing store).
// Webhook triggers are unaffected.
agentTriggersRoutes.get('/scheduler-status', async (c) => {
  return c.json({ cronEnabled: redisEnabled() })
})

agentTriggersRoutes.get('/', async (c) => {
  const actor = await triggerActor(c, c.req.query('teamId'))

  return c.json(await listTriggers(actor, c.req.query('targetSessionId')))
})

// Who created, changed or deleted each Trigger (#3755). Before the item routes, which would
// read `history` as a Trigger id.
agentTriggersRoutes.get('/history', async (c) => {
  const actor = await triggerActor(c, c.req.query('teamId'))

  return c.json(
    triggerHistoryResponseSchema.parse({
      changes: await readTriggerHistory(actor, c.req.query('triggerId')),
    }),
  )
})

registerTriggerItemRoutes(agentTriggersRoutes)

agentTriggersRoutes.post('/ready-routine', async (c) => {
  const body = await jsonObjectBody(c)
  const actor = withClient(c, await triggerActor(c, body.teamId))

  return c.json(await createReadyRoutine(body, actor))
})
