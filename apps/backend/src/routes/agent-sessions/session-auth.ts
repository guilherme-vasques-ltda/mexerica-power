import { agentConversations } from '@/lib/agent/db/shared'
import { scopedPathAllowed, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { verifyTriggerReadOnlyToken } from '@/lib/claude-code-preview/trigger-read-only-token'
import { verifyDashboardPanelToken } from '@/lib/dashboards/panel-principal'
import { AppError } from '@/lib/errors'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { logEvent } from '@/lib/observability'
import { requireAuth } from '@/middleware/auth'

import type { ChatAuth } from '@/mexerica/engine/chat'
import type { MiddlewareHandler } from 'hono'

export function bearerOf(header: string | undefined): string | undefined {
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
}

// Accept normal session tokens or runtime MCP tokens. A runtime bearer must match
// this path's session/team and pass the conversation-capability gates; never fall
// through into general access or expose a general token to configurable runtimes.
export const previewMcpOrSessionAuth: MiddlewareHandler<{ Variables: ChatAuth }> = async (
  c,
  next,
) => {
  const bearer = bearerOf(c.req.header('Authorization'))

  if (bearer && verifyDashboardPanelToken(bearer)) return next()
  const restricted =
    bearer && c.req.path.endsWith('/trigger-read-only-mcp')
      ? verifyTriggerReadOnlyToken(bearer, c.req.path)
      : null
  const standard = !restricted && bearer ? verifyPreviewMcpToken(bearer, c.req.path) : null
  const claims = restricted ?? standard

  if (!claims) return requireAuth(c, next)
  if (await isTokenRevoked(claims))
    throw new AppError(401, 'token_revoked', 'This conversation token has been revoked')
  if (standard && !scopedPathAllowed(c.req.path, standard))
    throw new AppError(403, 'forbidden', 'This token is not valid for this path')

  if (restricted) {
    const active = await agentConversations().findOne(
      { sessionId: restricted.sid, teamId: restricted.tid, userId: restricted.own },
      { projection: { claudeCodePreviewContext: 1, archivedAt: 1 } },
    )
    const turn = active?.claudeCodePreviewContext

    if (
      !active ||
      active.archivedAt ||
      !turn?.activeTurnReadOnly ||
      turn.activeTurnKey !== restricted.readOnlyTurn
    ) {
      logEvent('info', 'agent.trigger.read_only_denied', {
        session_id: restricted.sid,
        reason: 'session_token',
      })
      throw new AppError(403, 'trigger_read_only', 'This token is unavailable in the current turn.')
    }
  }
  c.set('userId', claims.sub)
  c.set('previewConversationOwnerUserId', claims.own)
  if (standard?.engine) c.set('engineGrant', standard.engine)
  if (standard?.lim) c.set('previewCredentialLimit', standard.lim)
  await next()
}
