// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { upgradeWebSocket } from 'hono/bun'
import { z } from 'zod'

import { config } from '@/config'
import { wakeOfflineBox } from '@/lib/agent/devices/box-wake'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { BOX_UPDATE_TARGETS, boxUpdateStatus } from '@/lib/claude-code-preview/box-update'
import { localRuntimeStatus } from '@/lib/claude-code-preview/local-runtime-report'
import {
  listRuntimeInstances,
  requireRuntimeInstance,
} from '@/lib/claude-code-preview/runtime-catalog'
import {
  deviceMetricsRuntimeId,
  listRuntimeMetricSamples,
} from '@/lib/claude-code-preview/runtime-metrics-store'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { runtimeGone } from '@/lib/claude-code-preview/runtime-refusal'
import {
  runtimeTerminalTarget,
  runtimeTerminalEvents,
} from '@/lib/claude-code-preview/runtime-terminal'
import {
  requestRuntimeUpdate,
  runtimeStatusWithUpdate,
} from '@/lib/claude-code-preview/runtime-updates'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { sessionConfigPickSchema } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { limitedOptions } from '@/mexerica/ios-model-limits/guard'
import { onceEach } from '@/mexerica/request-reads/reads'
import { requireTeamRole } from '@/middleware/auth'

import { registerBrowserTabRoutes } from './browser-tabs'
import { registerRuntimeDesktopRoutes } from './runtime-desktop'
import { registerRuntimeFileRoutes } from './runtime-files'
import { registerRuntimeQuotaRoutes } from './runtime-quota'


import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

const updateBodySchema = z.object({ target: z.enum(BOX_UPDATE_TARGETS).default('all') })

export function registerAgentRuntimeRoutes(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  teamScoped.use('/agent-runtimes/:runtimeId/*', async (c, next) => {
    if (
      !config.mexericaEngineEnabled &&
      parseLocalRuntimeId(c.req.param('runtimeId'))?.provider === 'mexerica-engine'
    )
      throw runtimeGone()
    await next()
  })
  registerRuntimeFileRoutes(teamScoped)
  registerRuntimeDesktopRoutes(teamScoped)
  registerBrowserTabRoutes(teamScoped)
  teamScoped.get('/runtime-terminal/:sessionId', async (c) => {
    const target = await runtimeTerminalTarget(
      c.get('teamId'),
      c.get('userId'),
      c.req.param('sessionId'),
    )

    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
      throw new AppError(426, 'upgrade_required', 'Connect with a WebSocket')

    return upgradeWebSocket(
      c as unknown as Context,
      runtimeTerminalEvents(target, { cols: c.req.query('cols'), rows: c.req.query('rows') }),
    )
  })

  teamScoped.get('/agent-runtimes', onceEach, async (c) => {
    const teamId = c.get('teamId')

    return c.json({
      runtimes: await listRuntimeInstances(
        teamId,
        c.get('userId'),
        c.req.query('mexericaEngine') === '1',
      ),
    })
  })
  teamScoped.get(
    '/agent-runtimes/:runtimeId/models',
    zv('query', z.object({ model: z.string().trim().min(1).max(500).optional() })),
    async (c) =>
      c.json(
        await runtimeModelCatalog(
          c.get('teamId'),
          c.req.param('runtimeId'),
          c.req.valid('query').model,
          c.get('userId'),
        ),
      ),
  )
  // A conversation that has not started yet picks from the runtime's own choices.
  teamScoped.get(
    '/agent-runtimes/:runtimeId/model-config',
    zv('query', sessionConfigPickSchema),
    async (c) => {
      const { options, reason } = await offeredSessionConfig(
        (model) =>
          runtimeModelCatalog(c.get('teamId'), c.req.param('runtimeId'), model, c.get('userId')),
        c.req.valid('query'),
      )

      const state = { status: 'dormant', options, ...(reason ? { reason } : {}) }

      return c.json(await limitedOptions(c, state))
    },
  )
  teamScoped.get(
    '/agent-runtimes/:runtimeId/metrics',
    zv('query', z.object({ hours: z.coerce.number().int().min(1).max(168).default(1) })),
    async (c) => {
      // With the actor, so a Box's agents are found as well.
      const instance = await requireRuntimeInstance(
        c.get('teamId'),
        c.req.param('runtimeId'),
        c.get('userId'),
      )
      const local = instance.kind === 'local' ? parseLocalRuntimeId(instance.id) : undefined
      const { hours } = c.req.valid('query')

      return c.json({
        // A local agent shows the computer it runs on; every agent there shares one series.
        samples: await listRuntimeMetricSamples(
          local ? deviceMetricsRuntimeId(local.userId, local.deviceId) : instance.id,
          Date.now() - hours * 3_600_000,
        ),
      })
    },
  )
  registerRuntimeQuotaRoutes(teamScoped)
  teamScoped.get('/agent-runtimes/:runtimeId/status', async (c) => {
    const instance = await requireRuntimeInstance(
      c.get('teamId'),
      c.req.param('runtimeId'),
      c.get('userId'),
    )

    if (instance.kind === 'local') {
      const runtimeUpdate = await boxUpdateStatus(instance.id)
      const status = await localRuntimeStatus(instance.id)

      // Sign-in waits here for the agent to answer, and a paused Box never would.
      if (!status.online && c.req.query('wake') === '1') await wakeOfflineBox(instance.id)

      return c.json({ ...status, ...(runtimeUpdate ? { runtimeUpdate } : {}) })
    }

    return c.json(await runtimeStatusWithUpdate(c.get('teamId'), c.get('userId'), instance))
  })
  teamScoped.post(
    '/agent-runtimes/:runtimeId/update',
    requireTeamRole('ADMINISTRATOR'),
    async (c) => {
      // With the actor, so a Box's agents (local runtimes) are found as well.
      const instance = await requireRuntimeInstance(
        c.get('teamId'),
        c.req.param('runtimeId'),
        c.get('userId'),
      )

      // Without a body, as every client before `target` sends it: everything, as before.
      const { target } = updateBodySchema.parse((await c.req.json().catch(() => null)) ?? {})

      return c.json(
        await requestRuntimeUpdate(c.get('teamId'), instance, c.get('userId'), target),
        202,
      )
    },
  )

  // Registering a runtime by address is gone: a runtime joins as a computer.
  for (const path of [
    '/agent-runtimes/external',
    '/agent-runtimes/pair',
    '/claude-code-runtimes',
    '/codex-runtimes',
  ])
    teamScoped.post(path, requireTeamRole('ADMINISTRATOR'), () => {
      throw new AppError(
        410,
        'runtime_registration_removed',
        'Connecting a runtime by address is no longer supported. Join it as a computer instead: create a token with `mexerica-admin join-token`, then start the runtime with `mexerica agent --join`.',
      )
    })
  teamScoped.post('/agent-runtimes', requireTeamRole('ADMINISTRATOR'), () => {
    throw new AppError(
      410,
      'managed_runtime_retired',
      'Managed runtimes are being retired. Add a computer from Mexerica or connect your own computer instead.',
    )
  })
}
