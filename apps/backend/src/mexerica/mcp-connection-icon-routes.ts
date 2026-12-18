import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  listMcpIcons,
  mcpIconInput,
  removeMcpIcon,
  saveMcpIcon,
  teamHasMcpServer,
} from './mcp-connection-icons'

import type { MiddlewareHandler } from 'hono'

type Variables = { teamId: string; cliToken?: unknown; agentRun?: unknown }

/**
 * Icons of the team's custom MCP connections, behind `adminOnly`: administrators, like the
 * servers themselves.
 */
export function createMcpConnectionIconRoutes(adminOnly: MiddlewareHandler) {
  const routes = new Hono<{ Variables: Variables }>()

  routes.use('*', adminOnly, async (c, next) => {
    if (c.req.method !== 'GET' && (c.get('cliToken') || c.get('agentRun'))) {
      throw new AppError(403, 'forbidden', 'Only signed-in members can change connection icons')
    }
    c.header('Cache-Control', 'no-store')
    await next()
  })

  routes.get('/', async (c) => c.json(await listMcpIcons(c.get('teamId'))))

  routes.put('/:serverId', zv('json', mcpIconInput), async (c) => {
    const teamId = c.get('teamId')
    const serverId = c.req.param('serverId')

    if (!(await teamHasMcpServer(teamId, serverId))) {
      throw new AppError(404, 'connection_not_found', 'Connection not found')
    }
    await saveMcpIcon(teamId, serverId, c.req.valid('json').image)

    return c.body(null, 204)
  })

  routes.delete('/:serverId', async (c) => {
    await removeMcpIcon(c.get('teamId'), c.req.param('serverId'))

    return c.body(null, 204)
  })

  return routes
}
