import { Hono } from 'hono'

import { executeSupabaseTool } from '@/lib/byos/supabase'
import { requireSupabaseIntegration, requireSupabaseMemberAccess } from '@/middleware/auth'
import { composioExecuteRoutes } from '@/routes/agent-sessions/composio-execute'

import type { SupabaseIntegrationVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

type AgentSupabaseVars = AgentVars & SupabaseIntegrationVariables

// The only way an agent reaches Supabase: a read-only tool allow-list executed
// through Composio, after the binding ACL and the session's selection
// (supabaseIntegrationIds defaults to []). No token leaves the backend.
export const supabaseScoped = new Hono<{ Variables: AgentSupabaseVars }>()

supabaseScoped.use('*', requireSupabaseIntegration())
supabaseScoped.use('*', requireSupabaseMemberAccess())
supabaseScoped.route('/', composioExecuteRoutes('supabase', executeSupabaseTool))
