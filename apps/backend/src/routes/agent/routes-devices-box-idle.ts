import { z } from 'zod'

import { requireDeviceAccess } from '@/lib/agent/devices/box-access'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { ALWAYS_ON, MAX_IDLE_MINUTES, MIN_IDLE_MINUTES } from '@/mexerica/box-idle/policy'
import { setIdleMinutes } from '@/mexerica/box-idle/store'

import { readTeamIdCandidate } from './team-scope'

import type { AgentDeviceRouteDependencies } from './routes-devices'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const deviceParam = z.object({ deviceId: z.string().trim().min(1).max(128) })
const idleSchema = z.object({
  minutes: z.union([
    z.literal(ALWAYS_ON),
    z.number().int().min(MIN_IDLE_MINUTES).max(MAX_IDLE_MINUTES),
  ]),
})

/** After how long without use a computer on the team's own account pauses; its managers decide. */
export function registerBoxIdleRoute(
  routes: Hono<{ Variables: AuthVariables }>,
  { access }: Pick<AgentDeviceRouteDependencies, 'access'>,
  save = setIdleMinutes,
) {
  routes.put(
    '/devices/:deviceId/box/idle',
    zv('param', deviceParam),
    zv('json', idleSchema),
    async (c) => {
      const { userId, deviceId } = await requireDeviceAccess(
        c.get('userId'),
        readTeamIdCandidate(c),
        c.req.valid('param').deviceId,
        'manage',
        access,
      )
      const { minutes } = c.req.valid('json')

      if (!(await save(userId, deviceId, minutes)))
        throw new AppError(
          409,
          'box_state',
          "Only a computer on the team's own account can change this",
        )

      return c.json({ idle: { minutes } })
    },
  )
}
