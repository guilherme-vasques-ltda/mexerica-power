import { Hono } from 'hono'

import { executeVercelTool } from '@/lib/byos/vercel'
import { requireVercelIntegration, requireVercelMemberAccess } from '@/middleware/auth'
import { composioExecuteRoutes } from '@/routes/agent-sessions/composio-execute'

import type { VercelIntegrationVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

type AgentVercelVars = AgentVars & VercelIntegrationVariables

// The only way an agent reaches Vercel: a read-only tool allow-list executed
// through Composio, after the binding ACL and the session's selection
// (vercelIntegrationIds defaults to []). No token leaves the backend.
export const vercelScoped = new Hono<{ Variables: AgentVercelVars }>()

vercelScoped.use('*', requireVercelIntegration())
vercelScoped.use('*', requireVercelMemberAccess())
vercelScoped.route('/', composioExecuteRoutes('vercel', executeVercelTool))
