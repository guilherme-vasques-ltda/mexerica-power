import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { SlackRuntime } from '@/routes/slack/types'

import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { questionChainStart } from '@/lib/agent/question-chain-start'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { supersedePendingAgentPermissions } from '@/lib/claude-code-preview/decision-waiter'
import { logEvent } from '@/lib/observability'
import { capture } from '@/lib/posthog'
import { admitTeamChannelTurn } from '@/mexerica/channel-turn/membership'
import { channelMembershipNotice } from '@/mexerica/channel-turn/membership-copy'
import { markSlackEvent } from '@/lib/slack/agent-bot'
import { addReactionSafe, postThreadMessage, RECEIPT_REACTION } from '@/routes/slack/shared'

type SlackTurnAdmissionArgs = {
  runtime: SlackRuntime
  userId: string
  teamId: string
  sessionId: string
  channel: string
  threadTs: string
  eventId: string
  renderedText: string
  actorUserId: string
  reactionMessageTs: string
}

async function supersedeBlockedPermission(
  args: SlackTurnAdmissionArgs,
  activeActorUserId?: string,
): Promise<void> {
  if (!activeActorUserId) return
  const superseded = await supersedePendingAgentPermissions({
    userId: activeActorUserId,
    sessionId: args.sessionId,
    supersededByUserId: args.actorUserId,
  })

  if (superseded === 0) return
  const properties = {
    session_id: args.sessionId,
    conversation_owner_user_id: args.userId,
    active_actor_user_id: activeActorUserId,
    incoming_actor_user_id: args.actorUserId,
    superseded_count: superseded,
    source: 'slack',
    metadata: await createMessageMetadata(args.actorUserId, 'slack'),
  }

  logEvent('info', 'agent.permission.superseded_by_user_message', properties)
  capture('agent_permission_superseded_by_user_message', {
    distinctId: args.actorUserId,
    properties,
  })
}

/**
 * Either this event owns the turn, or its message is handed to the live turn.
 * An incoming message also supersedes a blocking OpenAB tool approval so the
 * conversation can reach its next safe prompt boundary without cancelling the
 * whole backend turn.
 */
export async function claimSlackTurnOrQueue(args: SlackTurnAdmissionArgs): Promise<{
  release: () => void
  carried: PendingUserMessage[]
  startsQuestionChain: string[]
} | null> {
  const attribution = await createMessageMetadata(args.actorUserId, 'slack')
  const startsQuestionChain = [questionChainStart(attribution, args.eventId)]
  const message = buildPendingUserMessage({
    renderedText: args.renderedText,
    source: 'slack',
    metadata: { ...attribution, startsQuestionChain },
    actorUserId: args.actorUserId,
  })
  const turn = await admitTeamChannelTurn(args.teamId, {
    userId: args.userId,
    sessionId: args.sessionId,
    message,
    actorUserId: args.actorUserId,
    onQueued: async (activeActorUserId) => {
      await supersedeBlockedPermission(args, activeActorUserId)
      await addReactionSafe(
        args.runtime.botToken,
        args.channel,
        args.reactionMessageTs,
        RECEIPT_REACTION,
      )
    },
  })

  if (turn.mode === 'run')
    return { release: turn.release, carried: turn.carried, startsQuestionChain }
  if (turn.mode === 'membership_ended') {
    await postThreadMessage(
      args.runtime,
      args.channel,
      args.threadTs,
      await channelMembershipNotice(args.actorUserId),
    )
  } else if (turn.mode !== 'taken') {
    await postThreadMessage(
      args.runtime,
      args.channel,
      args.threadTs,
      turn.mode === 'dropped'
        ? "I'm mid-way through the previous message and couldn't hold on to that one — send it again in a moment."
        : "I couldn't safely resume that message after the previous turn. Please send it again.",
    )
  }
  await markSlackEvent(args.eventId, 'completed')

  return null
}
