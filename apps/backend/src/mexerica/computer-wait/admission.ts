// MEP-796: where a held send enters and leaves the session queue's own admission.
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { passComputerWaitGate } from './delivery'
import { requestedComputerWait } from './rules'
import { acceptComputerWait, stampComputerWait } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

type HeldSend = {
  body: { computerWait?: unknown }
  conversation: AgentConversation | null
  runOwnerUserId: string
  userId: string
  context: { decisionReplyTo?: string }
  runtimeOffline?: boolean
  snapshot?: { state?: string }
}

/**
 * The queue entry for a send that waits on its runtime. When its sender chose to wait for the
 * offline computer, it is held for up to 24 hours instead of the short grace: only a person's
 * new message, never an answer, and only for the computer the conversation is placed on.
 */
export async function heldSend(
  args: HeldSend,
  item: PendingUserMessage,
): Promise<PendingUserMessage> {
  const intentId = requestedComputerWait(args.body.computerWait)
  const conversation = args.conversation
  // As admitQueueableChat reads it: an offline computer, or a runtime that did not answer.
  const waits =
    args.runtimeOffline === true ||
    (Boolean(conversation?.claudeCodePreview) && args.snapshot?.state === 'disconnected')

  if (!intentId || !waits || !conversation) return item
  const { runtimeId, runtimeLabel, teamId, sessionId } = conversation

  if (args.context.decisionReplyTo || !runtimeId || !teamId)
    throw new AppError(
      409,
      'computer_wait_not_eligible',
      'This message cannot wait for its computer. Send it again when the computer is back.',
    )
  const wait = await acceptComputerWait({
    teamId,
    sessionId,
    ownerUserId: args.runOwnerUserId,
    actorUserId: args.userId,
    intentId,
    runtimeId,
    ...(runtimeLabel ? { runtimeLabel } : {}),
    item,
  })

  logEvent('info', 'agent.computer_wait.accepted', {
    wait_id: wait._id,
    session_id: sessionId,
    runtime_id: runtimeId,
    message_id: item.id,
    expires_at: wait.expiresAt.toISOString(),
  })

  return stampComputerWait(item, wait)
}

/**
 * The runtime a queued send runs on. A held send passes its gate here, right before its turn
 * starts: one that may no longer start leaves the queue, the session is let go, and this is null.
 */
export async function gatedChatRuntime(
  teamId: string,
  conversation: AgentConversation,
  item: PendingUserMessage,
  userId: string,
  releaseClaim: () => void,
) {
  const chatRuntime = await resolveConversationChatRuntime(teamId, conversation, { userId })

  if (await passComputerWaitGate(conversation, item)) return chatRuntime
  releaseClaim()

  return null
}
