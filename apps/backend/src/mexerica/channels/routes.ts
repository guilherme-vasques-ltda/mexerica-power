import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { fromSignedInApp } from '../owner-typed'

import { findOpenChannels } from './open'
import { parseRole, setBotRole } from './role'

import type { PeopleOf } from './open'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type TeamOf<V extends AuthVariables> = (
  c: Context<{ Variables: V }>,
  body?: Record<string, unknown>,
) => Promise<string>

/** Finding a channel to join, and an Agent's role. The team check and names come from the caller. */
export function createChannelsRoutes<V extends AuthVariables>(
  requireTeam: TeamOf<V>,
  peopleOf: PeopleOf,
) {
  const routes = new Hono<{ Variables: V }>()

  routes.get('/channels/open', async (c) => {
    if (!fromSignedInApp(c))
      throw new AppError(403, 'session_required', 'Only a signed-in person can look for channels')
    const teamId = await requireTeam(c)

    return c.json(await findOpenChannels(c.get('userId'), teamId, c.req.query(), peopleOf))
  })

  routes.patch('/conversations/:sessionId/role', async (c) => {
    if (!fromSignedInApp(c))
      throw new AppError(403, 'session_required', 'Only a signed-in person can set an Agent’s role')
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const teamId = await requireTeam(c, body)
    const role = parseRole(body.role)

    if (!(await setBotRole(c.req.param('sessionId'), c.get('userId'), teamId, role)))
      throw new AppError(404, 'not_found', 'Bot not found')

    return c.json({ role })
  })

  return routes
}
