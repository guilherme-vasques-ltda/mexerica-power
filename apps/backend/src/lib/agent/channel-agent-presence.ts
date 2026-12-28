// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Each agent in a chat with its presence (#3308), so the chat can say why one is not
// answering and its member list can show who can reply, whoever's agent it is.
import { readRuntimeStates } from '@/lib/claude-code-preview/runtime-state-store'
import { logError } from '@/lib/observability'

import { botPresence, botRuntimes } from './bot-presence'
import { channelAgentWork } from './channel-agent-work'
import { agentConversations, liveAttachment } from './db/shared'
import { isActiveTeamMember } from './devices/store'
import { usageHeld } from './pending-message-types'
import { listPendingUserMessages } from './pending-queue'
import { getLocalActiveAgentRun, runChannels } from './run-admission'
import { getActiveAgentRunsForSessions } from './run-store'

import type { BotPresence } from './bot-presence'
import type { ChannelAgentWork } from './channel-agent-work'
import type { AgentConversation } from './db/shared'

type Listed = { sessionId: string; ownerId: string }

/** The agents as they are when their presence cannot be read: the chat still lists them. */
export async function withPresence<T extends Listed>(
  teamId: string | undefined,
  agents: T[],
  channelId?: string,
): Promise<(T & { presence?: BotPresence; runtimeState?: ChannelAgentWork })[]> {
  if (!teamId || agents.length === 0) return agents

  return presences(teamId, agents, channelId).catch((error: unknown) => {
    logError('agent.channel.presence_failed', error, { team_id: teamId })

    return agents
  })
}

async function presences<T extends Listed>(teamId: string, agents: T[], channelId?: string) {
  const owners = [...new Set(agents.map((agent) => agent.ownerId))]
  const [rows, runs, members, holds] = await Promise.all([
    agentConversations()
      .find({ sessionId: { $in: agents.map((agent) => agent.sessionId) } })
      .project<
        { sessionId: string; runtimeId?: string } & Pick<AgentConversation, 'claudeCodePreview'>
      >({ _id: 0, sessionId: 1, runtimeId: 1, claudeCodePreview: 1 })
      .toArray(),
    getActiveAgentRunsForSessions(
      agents.map((agent) => ({ userId: agent.ownerId, sessionId: agent.sessionId })),
    ),
    Promise.all(owners.map((owner) => isActiveTeamMember(owner, teamId))),
    Promise.all(
      agents.map(async (agent) =>
        usageHeld((await listPendingUserMessages(agent.ownerId, agent.sessionId))[0]),
      ),
    ),
  ])
  const rowOf = new Map(rows.map((row) => [row.sessionId, row]))
  const removed = new Set(owners.filter((_, i) => !members[i]))
  const runtimes = await botRuntimes(
    teamId,
    agents.map((agent) => ({ userId: agent.ownerId, ...rowOf.get(agent.sessionId) })),
  )

  const live = await Promise.all(
    agents.map(async (agent, i) => {
      const local = getLocalActiveAgentRun(agent.ownerId, agent.sessionId)

      if (!local) return runs[i]
      if (!channelId) return local
      const channelIds = await runChannels({
        userId: agent.ownerId,
        sessionId: agent.sessionId,
        streamId: local.streamId,
      }).catch(() => local.channelIds)

      return { ...local, channelIds }
    }),
  )
  const ids = agents.map((agent, i) =>
    channelId && live[i]?.channelIds.includes(channelId)
      ? liveAttachment(rowOf.get(agent.sessionId))?.openabSessionId
      : undefined,
  )
  const states = ids.some(Boolean) ? await readRuntimeStates(teamId, ids) : []

  return agents.map((agent, i) => {
    const work = channelId && channelAgentWork(channelId, states[i], live[i])

    return {
      ...agent,
      presence: botPresence({
        ownerRemoved: removed.has(agent.ownerId),
        runtime: runtimes[i] ?? null,
        busy: Boolean(live[i]),
        usageHold: holds[i],
      }),
      ...(work ? { runtimeState: work } : {}),
    }
  })
}
