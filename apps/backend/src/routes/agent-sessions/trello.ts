import { Hono } from 'hono'

import { executeTrelloTool } from '@/lib/byos/trello'
import { requireTrelloIntegration, requireTrelloMemberAccess } from '@/middleware/auth'
import { composioExecuteRoutes } from '@/routes/agent-sessions/composio-execute'

import type { AgentTrelloVars } from '@/routes/agent-sessions/shared'

export const trelloScoped = new Hono<{ Variables: AgentTrelloVars }>()

trelloScoped.use('*', requireTrelloIntegration())
trelloScoped.use('*', requireTrelloMemberAccess())
trelloScoped.route('/', composioExecuteRoutes('trello', executeTrelloTool))
