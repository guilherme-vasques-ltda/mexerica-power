import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import {
  listMcpIcons,
  mcpIconInput,
  removeMcpIcon,
  saveMcpIcon,
  teamHasMcpServer,
} from './mcp-connection-icons'

import type { TeamAuthVariables } from '@/middleware/auth'

/** Icons of the team's custom MCP connections: administrators, like the servers themselves. */
export const mcpConnectionIconRoutes = new Hono<{ Variables: TeamAuthVariables }>()

mcpConnectionIconRoutes.use('*', requireTeamRole('ADMINISTRATOR'), async (c, next) => {
  if (c.req.method !== 'GET' && (c.get('cliToken') || c.get('agentRun'))) {
    throw new AppError(403, 'forbidden', 'Only signed-in members can change connection icons')
  }
  c.header('Cache-Control', 'no-store')
  await next()
})

mcpConnectionIconRoutes.get('/', async (c) => c.json(await listMcpIcons(c.get('teamId'))))

mcpConnectionIconRoutes.put('/:serverId', zv('json', mcpIconInput), async (c) => {
  const teamId = c.get('teamId')
  const serverId = c.req.param('serverId')

  if (!(await teamHasMcpServer(teamId, serverId))) {
    throw new AppError(404, 'connection_not_found', 'Connection not found')
  }
  await saveMcpIcon(teamId, serverId, c.req.valid('json').image)

  return c.body(null, 204)
})

mcpConnectionIconRoutes.delete('/:serverId', async (c) => {
  await removeMcpIcon(c.get('teamId'), c.req.param('serverId'))

  return c.body(null, 204)
})
