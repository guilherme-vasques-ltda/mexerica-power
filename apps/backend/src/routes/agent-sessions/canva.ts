import { Hono } from 'hono'

import { executeCanvaTool } from '@/lib/byos/canva'
import { requireCanvaIntegration, requireCanvaMemberAccess } from '@/middleware/auth'
import { composioExecuteRoutes } from '@/routes/agent-sessions/composio-execute'

import type { CanvaIntegrationVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

type AgentCanvaVars = AgentVars & CanvaIntegrationVariables

// The only way an agent reaches Canva: any Canva tool, executed in a Composio session
// after the binding ACL and the session's selection
// (canvaIntegrationIds defaults to []). No token leaves the backend.
export const canvaScoped = new Hono<{ Variables: AgentCanvaVars }>()

canvaScoped.use('*', requireCanvaIntegration())
canvaScoped.use('*', requireCanvaMemberAccess())
canvaScoped.route('/', composioExecuteRoutes('canva', executeCanvaTool))
