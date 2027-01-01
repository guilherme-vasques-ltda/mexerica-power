import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { requestOrigin } from '@/lib/request-origin'

import { languageOf } from '../drive/default-folders'
import { seatsUsed } from '../plans'

import {
  parseCloudAudienceSelection,
  parseCloudReserveRequest,
  parseCloudResumeRequest,
} from './customer-input'
import { customerDetails } from './customer-details'
import { removeCloudNotifyMe, requestCloudNotifyMe } from './notify-me'
import { customerPurchaseView } from './purchase-read'
import { readCloudCustomer } from './read'
import { readResumeOffer } from './resume-offer-read'
import { reserveCloudPurchase } from './reserve-purchase'
import { resumeCloudPurchase } from './resume-purchase'

import type { CustomerReadSettings } from './read'
import type { AuthVariables, TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context, MiddlewareHandler } from 'hono'

type Env = { Variables: TeamAuthVariables }

function humanSession(c: Parameters<MiddlewareHandler<Env>>[0]) {
  const team = c.get('team')
  const userId = c.get('userId')

  if (!team?.id || !userId || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
    throw new AppError(404, 'not_found', 'Not found')

  return { teamId: team.id, userId, role: c.get('teamRole') }
}

async function currentSeatsUsed(teamId: string) {
  if (!ObjectId.isValid(teamId)) throw new AppError(404, 'not_found', 'Not found')
  const team = await teams().findOne(
    { _id: new ObjectId(teamId), deletedAt: { $exists: false } },
    { projection: { members: 1 } },
  )

  if (!team) throw new AppError(404, 'not_found', 'Not found')

  return seatsUsed(team.members)
}

export function createCloudCustomerRoutes(
  settings: CustomerReadSettings,
  guards: {
    requireAuth: MiddlewareHandler<{ Variables: AuthVariables }>
    requireTeamMember: MiddlewareHandler<Env>
    requireAdministrator: MiddlewareHandler<Env>
  },
) {
  const app = new Hono<Env>()
  const forRequest = (c: Context): CustomerReadSettings => ({
    ...settings,
    offerContext: (teamId, selection) =>
      settings.offerContext(teamId, selection, requestOrigin(c)?.country),
  })

  app.get('/', guards.requireAuth, guards.requireTeamMember, async (c) => {
    const { teamId, userId, role } = humanSession(c)
    const local = forRequest(c)
    const requestedInterval = c.req.query('interval')
    const requestedAudience = c.req.query('audience')
    const requestedPeople = c.req.query('people')
    const selection =
      requestedAudience === undefined && requestedPeople === undefined
        ? undefined
        : parseCloudAudienceSelection(requestedAudience, requestedPeople)

    if (requestedInterval && requestedInterval !== 'month' && requestedInterval !== 'year')
      throw new AppError(400, 'invalid_interval', 'Unsupported billing interval')
    c.header('Cache-Control', 'private, no-store')
    const activeSeats = await currentSeatsUsed(teamId)

    if (role === 'ADMINISTRATOR' && selection && selection.people < activeSeats)
      throw new AppError(
        409,
        'seats_below_members',
        'The offer must cover every active team member',
      )

    const [result, purchase] = await Promise.all([
      readCloudCustomer(
        {
          teamId,
          canPurchase: role === 'ADMINISTRATOR',
          seatsUsed: activeSeats,
        },
        local,
        requestedInterval === 'year' ? 'year' : 'month',
        selection,
      ),
      customerPurchaseView({
        teamId,
        userId,
        isAdministrator: role === 'ADMINISTRATOR',
        now: settings.now?.() ?? new Date(),
        connected: settings.connected,
      }),
    ])

    const isAdministrator = role === 'ADMINISTRATOR'
    const [resumeOffer, details] = await Promise.all([
      isAdministrator ? readResumeOffer(teamId, local, purchase) : null,
      result.kind === 'hidden' ? {} : customerDetails({ teamId, userId, isAdministrator }),
    ])

    return c.json({
      ...result,
      ...details,
      ...(purchase ? { purchase } : {}),
      ...(resumeOffer ? { resumeOffer } : {}),
    })
  })

  app.post(
    '/reserve',
    guards.requireAuth,
    guards.requireTeamMember,
    guards.requireAdministrator,
    async (c) => {
      const { teamId, userId, role } = humanSession(c)

      if (role !== 'ADMINISTRATOR') throw new AppError(404, 'not_found', 'Not found')
      const request = parseCloudReserveRequest(await c.req.json().catch(() => null))
      const purchase = await reserveCloudPurchase(
        {
          teamId,
          userId,
          seatsUsed: await currentSeatsUsed(teamId),
          request,
          language: await languageOf(userId, c),
        },
        forRequest(c),
      )

      return c.json({ purchase }, 201)
    },
  )

  app.post(
    '/resume',
    guards.requireAuth,
    guards.requireTeamMember,
    guards.requireAdministrator,
    async (c) => {
      const { teamId, userId, role } = humanSession(c)

      if (role !== 'ADMINISTRATOR') throw new AppError(404, 'not_found', 'Not found')
      const request = parseCloudResumeRequest(await c.req.json().catch(() => null))
      const purchase = await resumeCloudPurchase({ teamId, userId, request }, forRequest(c))

      return c.json({ purchase })
    },
  )

  app.post(
    '/notify-me',
    guards.requireAuth,
    guards.requireTeamMember,
    guards.requireAdministrator,
    async (c) => {
      const { teamId, userId, role } = humanSession(c)

      if (role !== 'ADMINISTRATOR') throw new AppError(404, 'not_found', 'Not found')

      return c.json(await requestCloudNotifyMe(teamId, userId))
    },
  )

  app.delete('/notify-me', guards.requireAuth, guards.requireTeamMember, async (c) => {
    const { userId } = humanSession(c)

    return c.json(await removeCloudNotifyMe(userId))
  })

  return app
}
