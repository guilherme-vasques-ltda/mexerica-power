import { Hono } from 'hono'

import { executeFigmaTool } from '@/lib/byos/figma'
import { requireFigmaIntegration, requireFigmaMemberAccess } from '@/middleware/auth'
import { composioExecuteRoutes } from '@/routes/agent-sessions/composio-execute'

import type { FigmaIntegrationVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

type AgentFigmaVars = AgentVars & FigmaIntegrationVariables

// The only way an agent reaches Figma: a tool allow-list — reads, plus a file's
// comment thread — executed through Composio, after the binding ACL and the
// session's selection (figmaIntegrationIds defaults to []). No token leaves the
// backend.
export const figmaScoped = new Hono<{ Variables: AgentFigmaVars }>()

figmaScoped.use('*', requireFigmaIntegration())
figmaScoped.use('*', requireFigmaMemberAccess())
figmaScoped.route('/', composioExecuteRoutes('figma', executeFigmaTool))
