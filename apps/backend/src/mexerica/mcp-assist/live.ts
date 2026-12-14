import { ObjectId } from 'mongodb'

import { getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'
import { mcpServerUrlReason, teamMcpServers } from '@/lib/mcp/team-servers'
import { devices } from '@/lib/vault'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { enforceMcpConnectionPolicy } from '../connection-policy-mcp'
import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { queryServerBoundary } from '../mcp-query-profile'
import { botAudience } from '../plugins/audience'

import { currentGrant } from './grants'

import type { Grant } from './contract'
import type { Use } from './proxy'
import type { AgentRef } from '@/lib/agents/identity'

export async function liveGrant(agent: AgentRef, use: Use, grant: Grant, body: string) {
  const { userId, sessionId, teamId, serverId, deviceId, botId } = grant

  if (
    agent.credentialLimit ||
    agent.userId !== userId ||
    agent.sessionId !== sessionId ||
    (agent.conversationOwnerUserId ?? agent.userId) !== userId ||
    sessionId !== botId ||
    !ObjectId.isValid(serverId) ||
    !(await currentGrant(grant))
  )
    return false
  const [bot, member, device, server, policy] = await Promise.all([
    getConversation(sessionId, userId, teamId),
    getTeamMembership(userId, teamId),
    devices().findOne({ _id: deviceId, userId, state: 'enrolled', computer: { $exists: false } }),
    teamMcpServers().findOne({ _id: new ObjectId(serverId), teamId }),
    mongoConnectionPolicyStore.read({ teamId, botId, connection: `mcp:${serverId}` }),
  ])

  if (
    !device ||
    member?.role !== 'ADMINISTRATOR' ||
    !isLiveBotOf(bot, userId, teamId) ||
    bot.claudeCodePreviewContext?.activeTurnKey !== use.executionId ||
    bot.claudeCodePreviewContext.activeTurnOrigin !== 'user' ||
    !server ||
    server.url !== grant.resource ||
    server.updatedAt.toISOString() !== grant.revision ||
    server.headers.length ||
    queryServerBoundary(server).kind !== 'legacy' ||
    mcpServerUrlReason(server.url) ||
    policy?.mode !== 'all' ||
    (await botAudience({ userId, teamId }, botId)) !== 'owner'
  )
    return false
  const access = await getAgentCredentialAccess(agent, teamId)

  if (!access.mcpServerIds.includes(serverId)) return false
  await enforceMcpConnectionPolicy(teamId, agent, serverId, Buffer.from(body))

  return true
}
