import { Hono } from 'hono'

import {
  createUptimeKumaMonitor,
  deleteUptimeKumaMonitor,
  getUptimeKumaMonitor,
  listUptimeKumaMonitors,
  pauseUptimeKumaMonitor,
  resumeUptimeKumaMonitor,
  updateUptimeKumaMonitor,
} from '@/lib/byos/uptime-kuma'
import { zv } from '@/lib/validate'
import {
  requireBindingMemberAccess,
  requireUptimeKumaInstance,
  requireUptimeKumaMemberAccess,
} from '@/middleware/auth'
import { requireAgentWriteRole, requireSelectedBinding } from '@/routes/agent-sessions/shared'
import {
  handleFromBinding,
  monitorCreateSchema,
  monitorIdParam,
  monitorPatchSchema,
  uptimeKumaError,
} from '@/routes/uptime-kuma-instances/shared'

import type { AgentUptimeKumaVars } from '@/routes/agent-sessions/shared'

export const uptimeKumaScoped = new Hono<{ Variables: AgentUptimeKumaVars }>()

uptimeKumaScoped.use('*', requireUptimeKumaInstance())
uptimeKumaScoped.use('*', requireUptimeKumaMemberAccess())
uptimeKumaScoped.use('*', requireSelectedBinding('uptimeKumaInstanceId', 'Uptime Kuma instance'))
uptimeKumaScoped.use(
  '*',
  requireBindingMemberAccess<{ Variables: AgentUptimeKumaVars }>(
    (c) => c.get('uptimeKumaAccess'),
    'uptime_kuma_instance_agent_access_denied',
    'This Uptime Kuma instance is not enabled for this agent session',
  ),
)
uptimeKumaScoped.on(
  ['POST', 'PATCH', 'DELETE'],
  ['/monitors', '/monitors/*'],
  requireAgentWriteRole() as never,
)

uptimeKumaScoped.get('/monitors', async (c) => {
  const monitors = await listUptimeKumaMonitors(
    handleFromBinding(c.get('uptimeKumaBinding')),
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not list Uptime Kuma monitors')
  })

  return c.json({ monitors })
})

uptimeKumaScoped.post('/monitors', zv('json', monitorCreateSchema), async (c) => {
  const result = await createUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    c.req.valid('json') as Record<string, unknown>,
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not create Uptime Kuma monitor')
  })

  return c.json(result, 201)
})

uptimeKumaScoped.get('/monitors/:monitorId', async (c) => {
  const monitor = await getUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    monitorIdParam(c.req.param('monitorId')),
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not get Uptime Kuma monitor')
  })

  return c.json({ monitor })
})

uptimeKumaScoped.patch('/monitors/:monitorId', zv('json', monitorPatchSchema), async (c) => {
  const monitor = await updateUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    monitorIdParam(c.req.param('monitorId')),
    c.req.valid('json') as Record<string, unknown>,
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not update Uptime Kuma monitor')
  })

  return c.json({ monitor })
})

uptimeKumaScoped.post('/monitors/:monitorId/pause', async (c) => {
  await pauseUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    monitorIdParam(c.req.param('monitorId')),
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not pause Uptime Kuma monitor')
  })

  return c.body(null, 204)
})

uptimeKumaScoped.post('/monitors/:monitorId/resume', async (c) => {
  await resumeUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    monitorIdParam(c.req.param('monitorId')),
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not resume Uptime Kuma monitor')
  })

  return c.body(null, 204)
})

uptimeKumaScoped.delete('/monitors/:monitorId', async (c) => {
  await deleteUptimeKumaMonitor(
    handleFromBinding(c.get('uptimeKumaBinding')),
    monitorIdParam(c.req.param('monitorId')),
    c.req.query('deleteChildren') === 'true',
  ).catch((err: unknown) => {
    throw uptimeKumaError(err, 'Could not delete Uptime Kuma monitor')
  })

  return c.body(null, 204)
})
