import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireAuth, requireTeamRole } from '@/middleware/auth'

import { composioNameSource } from './composio-name-source'
import { mirrorBindingRename } from './composio-binding-rename'
import { isTeamCatalogKind } from './composio-google-toolkits'
import { composioTeamNameSource } from './composio-team-connections'
import { mcpNameSource, ownerNameSource, teamNameSource } from './connection-name-sources'
import { connectionNames, connectionRename } from './connection-names'

import type { ConnectionRename } from './connection-names'
import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth'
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

const list = async (source: Source | undefined) => ({
  version: 1 as const,
  connections: source ? await connectionNames(source.scope, source.label, source.load) : [],
})

async function rename(source: Source | undefined, input: ConnectionRename) {
  if (!source) throw new AppError(404, 'connection_not_found', 'Connection not found')
  await connectionNames(source.scope, source.label, source.load, input)
}

function validateConnectionType(service: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u.test(service)) {
    throw new AppError(400, 'invalid_connection_type', 'Invalid connection type')
  }
}

async function personalSource(service: string, userId: string): Promise<Source | undefined> {
  validateConnectionType(service)
  const source = ownerNameSource(service, userId) ?? (await composioNameSource(service, userId))

  return source && { scope: `personal:${userId}:${service}`, ...source }
}

async function teamSource(
  service: string,
  teamId: string,
  userId: string,
  role: string,
  space: string | undefined,
): Promise<Source | undefined> {
  validateConnectionType(service)
  if (space !== undefined && space !== 'mine' && space !== 'team') {
    throw new AppError(400, 'invalid_connection_space', 'Unknown connection space')
  }
  const team = parseObjectId(teamId, 'teamId').toHexString()
  const privateSpace = space === 'mine'
  // The team's catalog connections (MEP-96) are named only in the team's space.
  const composio = privateSpace
    ? undefined
    : await composioTeamNameSource(service, team, userId, role)

  if (composio) return { scope: `team:${team}:shared:${service}`, ...composio }
  const source = teamNameSource(service, team, userId, role, privateSpace)

  if (privateSpace && source) {
    const ownerSource = ownerNameSource(service, userId, { id: team, label: source.label })

    if (ownerSource) return { scope: `personal:${userId}:${service}`, ...ownerSource }
  }

  return source && { scope: `team:${team}:shared:${service}`, ...source }
}

function mcpSource(teamId: string): Source {
  const team = parseObjectId(teamId, 'teamId').toHexString()

  return { scope: `mcp:${team}`, ...mcpNameSource(team) }
}

export const personalConnectionNameRoutes = new Hono<{ Variables: AuthVariables }>()

personalConnectionNameRoutes.use('*', requireAuth, humanWithNames)
personalConnectionNameRoutes.get('/:service', async (c) =>
  c.json(await list(await personalSource(c.req.param('service'), c.get('userId')))),
)
personalConnectionNameRoutes.patch('/:service', zv('json', connectionRename), async (c) => {
  await rename(await personalSource(c.req.param('service'), c.get('userId')), c.req.valid('json'))

  return c.body(null, 204)
})

export const teamConnectionNameRoutes = new Hono<{ Variables: TeamAuthVariables }>()

teamConnectionNameRoutes.use('*', humanWithNames)
teamConnectionNameRoutes.get('/:service', async (c) =>
  c.json(
    await list(
      await teamSource(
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
  const space = c.req.query('space')

  await rename(
    await teamSource(
      c.req.param('service'),
      c.get('teamId'),
      c.get('userId'),
      c.get('teamRole'),
      space,
    ),
    c.req.valid('json'),
  )
  // The older Figma or Trello name follows to its moved catalog row (MEP-99).
  const service = c.req.param('service')

  if (isTeamCatalogKind(service) && space !== 'mine') {
    await mirrorBindingRename(service, c.get('teamId'), c.get('userId'), c.req.valid('json'))
  }

  return c.body(null, 204)
})

export const mcpConnectionNameRoutes = new Hono<{ Variables: TeamAuthVariables }>()

mcpConnectionNameRoutes.use('*', requireTeamRole('ADMINISTRATOR'), humanWithNames)
mcpConnectionNameRoutes.get('/', async (c) => c.json(await list(mcpSource(c.get('teamId')))))
mcpConnectionNameRoutes.patch('/', zv('json', connectionRename), async (c) => {
  await rename(mcpSource(c.get('teamId')), c.req.valid('json'))

  return c.body(null, 204)
})
