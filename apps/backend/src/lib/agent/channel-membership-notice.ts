// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { guestChat } from './db/bot-guests'
import { channelKind } from './db/channel-notes'
import { agentConversations } from './db/shared'
import { systemSender } from './message-metadata'

import type { AgentConversation } from './db'

const SENDER = 'nuphos:channel-membership'

/** What a running turn is told as its agent joins or leaves a channel. */
export const membershipNotice = (
  channel: Pick<AgentConversation, 'sessionId' | 'external'>,
  joined: boolean,
) => {
  const name = `${channelKind(channel)} (channelId ${channel.sessionId})`

  return joined
    ? `You were added to ${name}. channel_post now reaches the people there.`
    : `You were removed from ${name}. You can no longer read or post there.`
}

/**
 * Tells an agent's running turn it joined or left a channel, as the channels that led the
 * turn are now out of date (#6232). An idle agent is not woken: its next turn's lead names
 * its channels. A turn that cannot take the steer is left to that lead too.
 */
export async function steerMembershipNotice(
  agentSessionId: string,
  teamId: string,
  channel: Pick<
    AgentConversation,
    'sessionId' | 'external' | 'userId' | 'participantIds' | 'guestAgentIds' | 'guestSpans'
  >,
  joined: boolean,
) {
  try {
    const agent = await agentConversations().findOne({ sessionId: agentSessionId, teamId })

    if (!agent || agent.kind === 'channel' || agent.archivedAt) return
    // Mexerica: its own turns never act in a chat it is only a guest in (MEP-207).
    if (guestChat(channel, agent.sessionId, agent.userId)) return
    // Lazy so importing this does not pull in the runtime graph.
    const [{ getActiveAgentRunForSession }, { steerConversationRuntime }, { insertedUnsigned }] =
      await Promise.all([
        import('@/lib/agent/run-store'),
        import('@/lib/claude-code-preview/session-execution-state'),
        import('@/mexerica/owner-typed'),
      ])
    const active = await getActiveAgentRunForSession(agent.userId, agent.sessionId)

    // As with a post's notice, only a turn its owner runs takes the steer (`steerRunningTurn`).
    if (!active || (active.actorUserId && active.actorUserId !== agent.userId)) return
    // Mexerica: system channel notices steered into a running turn revoke direct-owner provenance (MEP-900).
    await insertedUnsigned(agent.sessionId)
    await steerConversationRuntime(
      agent,
      {
        text: membershipNotice(channel, joined),
        userId: agent.userId,
        metadata: systemSender(SENDER, 'Nuphos'),
        expectedTurnKey: agent.claudeCodePreviewContext?.activeTurnKey,
      },
      randomUUID(),
    )
  } catch (error) {
    if (error instanceof AppError && error.code === 'runtime_steering_unavailable') return
    logError('agent.channel.membership_notice_failed', error, {
      channel_id: channel.sessionId,
      session_id: agentSessionId,
    })
  }
}
