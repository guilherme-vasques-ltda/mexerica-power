import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { STORAGE_SERVICES, connectionBody } from './connection-target'
import { findConnection, publicConnection, removeConnection, saveConnection } from './connections'
import { failed, json, parsed, personOnly } from './http'

import type { ConnectionDeps } from './connections'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

/** The signed-in person in a team they belong to; the keys are theirs alone, never an agent's. */
export async function owner(c: Ctx) {
  personOnly(c)
  const userId = c.get('userId')
  const teamId = c.req.param('teamId') ?? ''

  if (!(await getTeamMembership(userId, teamId)))
    throw new AppError(404, 'not_found', 'Team not found')

  return { teamId, userId }
}

/**
 * The person's own bucket in a team: where the files of the spaces they pay for go from then on.
 * The keys go in once and never come back out.
 */
export function registerConnectionRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  ready: () => MexericaBotStorageSettings,
  deps: ConnectionDeps = {},
) {
  const base = '/teams/:teamId/mexerica-storage/connection'

  app.get(base, async (c) => {
    ready()
    const { teamId, userId } = await owner(c)
    const connection = await findConnection(teamId, userId)

    return c.json({
      connection: connection ? publicConnection(connection) : null,
      services: Object.entries(STORAGE_SERVICES).map(([id, service]) => ({ id, ...service })),
    })
  })

  app.put(base, async (c) => {
    const settings = ready()
    const who = await owner(c)
    const input = parsed(connectionBody, await json(c))

    return c.json({
      connection: publicConnection(await saveConnection(settings, who, input, deps).catch(failed)),
    })
  })

  app.delete(base, async (c) => {
    ready()
    await removeConnection(await owner(c)).catch(failed)

    return c.json({ ok: true })
  })
}
