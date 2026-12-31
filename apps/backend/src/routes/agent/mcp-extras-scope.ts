import { credentialSource } from '@/lib/agent/db/credential-source'
import { getTeamMembership } from '@/lib/identity'
import { withAdminOnlyMcp } from '@/mexerica/mcp-admin-only'

import { normalizeCredentialAccess } from '@/lib/agent/credential-normalize'

import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import type { McpExtrasCtx, PromptServerScope } from '@/mexerica/mcp-extras/routes'

/** Mexerica (MEP-897): the human's verified team and the Bot's MCP servers for a session. */
export async function resolveMcpExtrasScope(
  c: McpExtrasCtx,
  userId: string,
  sessionId: string,
): Promise<PromptServerScope | null> {
  const given = c.req.query('teamId')

  if (given !== undefined && !given.trim()) return null
  const asked = readTeamIdCandidate(c)
  const teamId = await resolveVerifiedTeamId(c, asked)

  if (asked && teamId !== asked) return null
  if (!teamId || !(await getTeamMembership(userId, teamId))) return null
  const conv = await assertConversationSendable(sessionId, userId, teamId)

  if (!conv || conv.archivedAt || conv.kind === 'channel') return null
  const source = await credentialSource(conv)
  const access = await withAdminOnlyMcp(
    normalizeCredentialAccess(source.credentialAccess),
    source,
    teamId,
    conv.userId,
    userId,
  )

  return { teamId, botId: source.sessionId, mcpServerIds: access.mcpServerIds }
}
