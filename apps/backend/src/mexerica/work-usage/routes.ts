import { Hono } from 'hono'
import { z } from 'zod'

import { isTimeZone } from '@/lib/agent/agent-stats-time'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'

import { workUsageReport } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const query = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/u),
  zone: z.string().max(64).refine(isTimeZone),
  author: z.string().min(1).max(128).optional(),
})

export function createWorkUsageRoutes({
  read = workUsageReport,
  now = () => new Date(),
  stillMember = async (userId: string, teamId: string) =>
    Boolean(await getTeamMembership(userId, teamId)),
} = {}) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.use('*', (c, next) => {
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    c.header('Cache-Control', 'private, no-store')

    return next()
  })

  app.get('/', zv('query', query), async (c) => {
    const scope = { teamId: c.get('teamId'), userId: c.get('userId') }
    const result = await read(scope, c.req.valid('query'), now())

    if (!(await stillMember(scope.userId, scope.teamId)))
      throw new AppError(403, 'forbidden', 'You are not a member of this team')

    return c.json(result)
  })

  return app
}
