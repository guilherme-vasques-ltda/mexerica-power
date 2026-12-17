// MEP-997: whoever manages a machine sets its RAM limit. The machine keeps it and answers with
// what it saved; an offline machine cannot take it.
import { requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { requestInstances } from '@/lib/agent/devices/local-runtime/instances'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { memoryLimitSchema } from './limit'

import type { MemoryLimit } from './limit'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export type MemoryLimitDeps = {
  manage: (actorId: string, teamId: string, deviceId: string) => Promise<{ userId: string }>
  online: (userId: string, deviceId: string) => Promise<boolean>
  set: (
    target: { userId: string; actorId: string; deviceId: string; teamId: string },
    limit: MemoryLimit,
  ) => Promise<Record<string, unknown>>
}

const defaultDeps: MemoryLimitDeps = {
  manage: (actorId, teamId, deviceId) => requireDeviceAccess(actorId, teamId, deviceId, 'manage'),
  online: async (userId, deviceId) =>
    Boolean((await runtimePresenceStore().get(userId, deviceId))?.status),
  set: (target, limit) => requestInstances(target, { method: 'memoryLimit', ...limit }, {}),
}

export async function setComputerMemoryLimit(
  teamId: string,
  actorId: string,
  deviceId: string,
  limit: MemoryLimit,
  deps: MemoryLimitDeps = defaultDeps,
): Promise<MemoryLimit> {
  const { userId } = await deps.manage(actorId, teamId, deviceId)

  if (!(await deps.online(userId, deviceId)))
    throw new AppError(
      409,
      'runtime_offline',
      'The computer is offline. Turn it on, then change this.',
    )
  const saved = memoryLimitSchema.safeParse(
    await deps.set({ userId, actorId, deviceId, teamId }, limit),
  )

  if (!saved.success)
    throw new AppError(
      502,
      'agent_instance_invalid_response',
      'The computer returned an invalid answer.',
    )

  return saved.data
}

export function registerMemoryLimitRoute(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  teamScoped.put('/computers/:deviceId/memory-limit', zv('json', memoryLimitSchema), async (c) =>
    c.json(
      await setComputerMemoryLimit(
        c.get('teamId'),
        c.get('userId'),
        c.req.param('deviceId'),
        c.req.valid('json'),
      ),
    ),
  )
}
