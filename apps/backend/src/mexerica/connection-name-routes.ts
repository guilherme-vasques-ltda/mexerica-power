import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireAuth, requireTeamRole } from '@/middleware/auth'

import { mcpNameSource, personalNameSource, teamNameSource } from './connection-name-sources'
import { connectionNames, connectionRename } from './connection-names'

import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth'
import type { ConnectionRename } from './connection-names'
import type { MiddlewareHandler } from 'hono'

const humanWithNames: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  if (!config.byos.mexericaConnectionNames) {
    throw new AppError(404, 'connection_names_disabled', 'Connection names are not enabled')
  }
  if (c.get('cliToken') || c.get('agentRun')) {
    throw new AppError(403, 'forbidden', 'Only signed-in members can manage connection names')
  }
  c.header('Cache-Control', 'no-store')
  await next()
}

type Source = {
  scope: string
  label: string
  load: Parameters<typeof connectionNames>[2]
}

const list = async ({ scope, label, load }: Source) => ({
  version: 1 as const,
  connections: await connectionNames(scope, label, load),
})

async function rename({ scope, label, load }: Source, input: ConnectionRename) {
  await connectionNames(scope, label, load, input)
}

function personalSource(service: string, userId: string): Source {
  return { scope: `personal:${userId}:${service}`, ...personalNameSource(service, userId) }
}

function teamSource(
  service: string,
  teamId: string,
  userId: string,
  role: string,
  space: string | undefined,
): Source {
  if (space !== undefined && space !== 'mine' && space !== 'team') {
    throw new AppError(400, 'invalid_connection_space', 'Unknown connection space')
  }
  const team = parseObjectId(teamId, 'teamId').toHexString()
  const privateSpace = space === 'mine'
  const owner = privateSpace ? `private:${userId}` : 'shared'

  return {
    scope: `team:${team}:${owner}:${service}`,
    ...teamNameSource(service, team, userId, role, privateSpace),
  }
}

function mcpSource(teamId: string): Source {
  const team = parseObjectId(teamId, 'teamId').toHexString()

  return { scope: `mcp:${team}`, ...mcpNameSource(team) }
}

export const personalConnectionNameRoutes = new Hono<{ Variables: AuthVariables }>()

personalConnectionNameRoutes.use('*', requireAuth, humanWithNames)
personalConnectionNameRoutes.get('/:service', async (c) =>
  c.json(await list(personalSource(c.req.param('service'), c.get('userId')))),
)
personalConnectionNameRoutes.patch('/:service', zv('json', connectionRename), async (c) => {
  await rename(personalSource(c.req.param('service'), c.get('userId')), c.req.valid('json'))

  return c.body(null, 204)
})

export const teamConnectionNameRoutes = new Hono<{ Variables: TeamAuthVariables }>()

teamConnectionNameRoutes.use('*', humanWithNames)
teamConnectionNameRoutes.get('/:service', async (c) =>
  c.json(
    await list(
      teamSource(
        c.req.param('service'),
        c.get('teamId'),
        c.get('userId'),
        c.get('teamRole'),
        c.req.query('space'),
      ),
    ),
  ),
)
teamConnectionNameRoutes.patch('/:service', zv('json', connectionRename), async (c) => {
  await rename(
    teamSource(
      c.req.param('service'),
      c.get('teamId'),
      c.get('userId'),
      c.get('teamRole'),
      c.req.query('space'),
    ),
    c.req.valid('json'),
  )

  return c.body(null, 204)
})

export const mcpConnectionNameRoutes = new Hono<{ Variables: TeamAuthVariables }>()

mcpConnectionNameRoutes.use('*', requireTeamRole('ADMINISTRATOR'), humanWithNames)
mcpConnectionNameRoutes.get('/', async (c) => c.json(await list(mcpSource(c.get('teamId')))))
mcpConnectionNameRoutes.patch('/', zv('json', connectionRename), async (c) => {
  await rename(mcpSource(c.get('teamId')), c.req.valid('json'))

  return c.body(null, 204)
})
