import { ObjectId } from 'mongodb'

import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { getTeamMembership } from '@/lib/identity'

import { botSourceOf } from '../bot-topics/bot-source'

import { eraseWhere } from './connections'
import { closeConnection } from './grants'
import { accountGate } from './kept-accounts'
import { stillMember } from './membership'
import { officialMcpProvider } from './providers'
import { officialMcpConnections } from './store'

import type { TokenDeps } from './tokens'
import type { AgentRef } from '@/lib/agents/identity'

export type UsableDeps = TokenDeps & {
  membership?: typeof getTeamMembership
  source?: typeof botSourceOf
}

/**
 * Who may use the account in this conversation: only its owner acting in their own
 * conversation, still in the team; under a Bot or in its private topics, only a Bot the owner
 * allowed on that account.
 * Without an account id (a session set up before several accounts), the oldest account.
 */
export async function usableConnection(
  agent: AgentRef,
  teamId: string,
  providerId: string,
  accountId: string | undefined,
  deps: UsableDeps,
) {
  const owner = agent.conversationOwnerUserId ?? agent.userId

  if (agent.userId !== owner) return null
  if (!(await (deps.membership ?? getTeamMembership)(owner, teamId))) {
    // Someone who left the team keeps nothing here: revoke at the provider and remove.
    await eraseWhere({ teamId, userId: owner }, deps).catch(() => {})

    return null
  }
  if (accountId !== undefined && !/^[a-f0-9]{24}$/u.test(accountId)) return null
  const connection = await officialMcpConnections().findOne(
    {
      teamId,
      userId: owner,
      provider: providerId as never,
      ...(accountId === undefined ? {} : { _id: new ObjectId(accountId) }),
      status: officialMcpProvider(providerId)?.signInLapses
        ? { $in: ['active', 'reconnect'] }
        : 'active',
    },
    { sort: { createdAt: 1, _id: 1 } },
  )

  if (!connection) return null

  // A connection made in an earlier entry in the team ended with it.
  if (!(await stillMember(connection))) {
    await closeConnection({ _id: connection._id }, deps.fetch).catch(() => {})

    return null
  }
  const source = await (deps.source ?? botSourceOf)(agent.sessionId)

  if (!source || source.userId !== owner || !(await accountGate(source))(connection)) return null
  // A topic reads what its Bot reads, less the Studio, which stays in the Bot's own conversation.
  const liveBot = !source.topic && isLiveBotOf(source, owner, teamId)

  // The choice for the provider is the Bot's, or the one a Task brought from its Bot.
  return { connection, chooser: source.sessionId, liveBot }
}
