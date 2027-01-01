import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { readCloudCustomer } from './read'
import { customerPurchaseView } from './purchase-read'
import { removeCloudNotifyMe, requestCloudNotifyMe } from './notify-me'

import type { CustomerReadSettings } from './read'
import type { AuthVariables, TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

type Env = { Variables: TeamAuthVariables }

export function createCloudCustomerRoutes(
  settings: CustomerReadSettings,
  guards: {
    requireAuth: MiddlewareHandler<{ Variables: AuthVariables }>
    requireTeamMember: MiddlewareHandler<Env>
    requireAdministrator?: MiddlewareHandler<Env>
  },
) {
  const app = new Hono<Env>()
  const requireAdministrator =
    guards.requireAdministrator ??
    (async (c, next) => {
      if (c.get('teamRole') !== 'ADMINISTRATOR')
        throw new AppError(404, 'not_found', 'Not found')
      await next()
    })

  app.get('/', guards.requireAuth, guards.requireTeamMember, async (c) => {
    const teamId = c.get('team')?.id
    const role = c.get('teamRole')
    const requestedInterval = c.req.query('interval')

    if (!teamId || !role || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    if (requestedInterval && requestedInterval !== 'month' && requestedInterval !== 'year')
      throw new AppError(400, 'invalid_interval', 'Unsupported billing interval')
    c.header('Cache-Control', 'private, no-store')

    const [result, purchase] = await Promise.all([
      readCloudCustomer(
        { teamId, canPurchase: role === 'ADMINISTRATOR' },
        settings,
        requestedInterval === 'year' ? 'year' : 'month',
      ),
      customerPurchaseView({
        teamId,
        userId: c.get('userId'),
        isAdministrator: role === 'ADMINISTRATOR',
        now: settings.now?.() ?? new Date(),
      }),
    ])

    return c.json(purchase ? { ...result, purchase } : result)
  })

  app.post(
    '/notify-me',
    guards.requireAuth,
    guards.requireTeamMember,
    requireAdministrator,
    async (c) => {
    const teamId = c.get('team')?.id
    const role = c.get('teamRole')
    const userId = c.get('userId')

    if (!teamId || !userId || role !== 'ADMINISTRATOR' || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')

    return c.json(await requestCloudNotifyMe(teamId, userId))
    },
  )

  app.delete(
    '/notify-me',
    guards.requireAuth,
    guards.requireTeamMember,
    requireAdministrator,
    async (c) => {
    const role = c.get('teamRole')
    const userId = c.get('userId')

    if (!userId || role !== 'ADMINISTRATOR' || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')

    return c.json(await removeCloudNotifyMe(userId))
    },
  )

  return app
}
