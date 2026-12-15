import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { verifyTriggerReadOnlyToken } from '@/lib/claude-code-preview/trigger-read-only-token'
import { AppError } from '@/lib/errors'
import { calledToolName } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'
import { approvedReadTool } from '@/mexerica/trigger-read-only'

import { serveMcp } from './mcp'
import { bearerOf } from './session-auth'

import type { AgentVars } from './shared'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Handler } from 'hono'

export const readOnlyTriggerMcp: Handler<{ Variables: AgentVars & TeamAuthVariables }> = (c) =>
  serveMcp(c, async (payload) => {
    const bearer = bearerOf(c.req.header('Authorization'))
    const claims = bearer ? verifyTriggerReadOnlyToken(bearer, c.req.path) : null
    const ctx = claims?.readOnlyTurn
      ? await resolvePreviewToolContext({
          userId: claims.sub,
          conversationOwnerUserId: claims.own,
          teamId: claims.tid,
          sessionId: claims.sid,
        })
      : null
    const name = calledToolName(payload)

    if (
      !ctx?.turnReadOnly ||
      ctx.turnKey !== claims?.readOnlyTurn ||
      (name && !approvedReadTool(name))
    ) {
      logEvent('info', 'agent.trigger.read_only_denied', {
        session_id: claims?.sid,
        reason: 'mcp_request',
      })
      throw new AppError(
        403,
        'trigger_read_only',
        'This operation is unavailable in the read-only trigger turn.',
      )
    }

    return nuphosToolsMcp({ ...ctx, agentRuntime: 'claude-code' })
  })
