import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { readCloudCustomer } from './read'

import type { CustomerReadSettings } from './read'
import type { AuthVariables, TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

type Env = { Variables: TeamAuthVariables }

export function createCloudCustomerRoutes(
  settings: CustomerReadSettings,
  guards: {
    requireAuth: MiddlewareHandler<{ Variables: AuthVariables }>
    requireTeamMember: MiddlewareHandler<Env>
  },
) {
  const app = new Hono<Env>()

  app.get('/', guards.requireAuth, guards.requireTeamMember, async (c) => {
    const teamId = c.get('team')?.id
    const role = c.get('teamRole')
    const requestedInterval = c.req.query('interval')

    if (!teamId || !role || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    if (requestedInterval && requestedInterval !== 'month' && requestedInterval !== 'year')
      throw new AppError(400, 'invalid_interval', 'Unsupported billing interval')
    c.header('Cache-Control', 'private, no-store')

    return c.json(
      await readCloudCustomer(
        { teamId, canPurchase: role === 'ADMINISTRATOR' },
        settings,
        requestedInterval === 'year' ? 'year' : 'month',
      ),
    )
  })

  return app
}
