// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { SlackRuntime } from '@/routes/slack/types'

import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { questionChainStart } from '@/lib/agent/question-chain-start'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { turnRunner } from '@/lib/agent/turn-runner'
import { markSlackEvent } from '@/lib/slack/agent-bot'
import { addReactionSafe, postThreadMessage, RECEIPT_REACTION } from '@/routes/slack/shared'

type SlackTurnAdmissionArgs = {
  runtime: SlackRuntime
  userId: string
  sessionId: string
  channel: string
  threadTs: string
  eventId: string
  renderedText: string
  actorUserId: string
  reactionMessageTs: string
}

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
  const turn = await turnRunner.admitChannelTurn({
    userId: args.userId,
    sessionId: args.sessionId,
    message,
    actorUserId: args.actorUserId,
    onQueued: async () => {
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
  if (turn.mode !== 'taken') {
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
