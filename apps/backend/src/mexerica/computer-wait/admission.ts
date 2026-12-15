// MEP-796: admit signed-in, explicitly authorized text sends through /agent/chat.
import { agentMessages } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  enqueuePendingUserMessage,
  hasPendingUserMessage,
} from '@/lib/agent/pending-messages'
import { sessionReleased } from '@/lib/agent/session-released'
import { openSignInRequest } from '@/lib/agent/sign-in-request'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { acceptComputerWait, computerWaitConflict, computerWaits, stampComputerWait } from './store'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { QueueableChat } from '@/routes/agent/session-queue-turn'

const notEligible = () =>
  new AppError(409, 'computer_wait_not_eligible', 'This message cannot wait for its computer')

export async function admitComputerWait(
  intentId: string,
  args: Omit<QueueableChat, 'snapshot' | 'runtimeOffline'>,
) {
  const { body, context, conversation, userId, streamId } = args
  const runtimeId = conversation?.runtimeId
  const message = args.clientView.at(-1)

  if (
    !context.signedIn ||
    !conversation?.teamId ||
    !runtimeId ||
    !parseLocalRuntimeId(runtimeId) ||
    body.runtimeId !== runtimeId ||
    body.resume ||
    body.resumeReason ||
    body.continueAfterInterruption ||
    body.clientMessageId ||
    context.decisionReplyTo ||
    openSignInRequest(conversation) ||
    !message ||
    message.role !== 'user' ||
    !/^[\w-]{1,128}$/.test(message.id) ||
    !Array.isArray(message.parts) ||
    message.parts.length === 0 ||
    message.parts.some((part) => part?.type !== 'text' || typeof part.text !== 'string')
  )
    throw notEligible()

  const { teamId, sessionId, userId: ownerUserId, runtimeLabel } = conversation
  const scope = { teamId, sessionId, actorUserId: userId, intentId }
  const existing = await computerWaits().findOne(scope, { projection: { _id: 1 } })

  if (!existing) {
    if (await hasPendingUserMessage(ownerUserId, sessionId, message.id))
      throw computerWaitConflict()
    if (
      await agentMessages().findOne(
        { sessionId, userId: ownerUserId, messageId: message.id },
        { projection: { _id: 1 } },
      )
    )
      throw computerWaitConflict()
    const resolved = await resolveConversationChatRuntime(teamId, conversation, { userId }).catch(
      (error: unknown) => {
        if (error instanceof AppError && error.code === 'runtime_offline') return null
        throw error
      },
    )

    if (resolved && resolved.endpoint.runtimeId !== runtimeId) throw notEligible()
  }
  const parts = message.parts.flatMap((part) =>
    part.type === 'text' ? [{ type: 'text' as const, text: part.text }] : [],
  )
  const text = parts.map((part) => part.text).join('\n\n')

  if (!text.trim()) throw notEligible()
  const metadata = parseMessageMetadata(message.metadata)
  const item: PendingUserMessage = {
    ...buildPendingUserMessage({
      renderedText: text,
      source: 'app',
      actorUserId: userId,
      metadata,
    }),
    id: message.id,
    // Use current permissions at dispatch. Persist only the validated text and attribution.
    chat: {
      streamId,
      message: { id: message.id, role: 'user', parts, metadata },
      locale: context.locale,
      localTools: false,
    },
  }
  const wait = await acceptComputerWait({
    ...scope,
    ownerUserId,
    runtimeId,
    runtimeLabel,
    item,
  })

  if (wait.status === 'waiting' && wait.item) {
    await enqueuePendingUserMessage(ownerUserId, sessionId, stampComputerWait(wait.item, wait))
    sessionReleased(ownerUserId, sessionId)
  }
  logEvent('info', 'agent.computer_wait.accepted', {
    wait_id: wait._id,
    session_id: sessionId,
    runtime_id: runtimeId,
  })

  return { status: 'queued' as const, streamId }
}

export async function queuedComputerWaitInput(
  item: PendingUserMessage,
  target: { teamId: string; sessionId: string; runtimeId?: string; userId: string },
  actorUserId: string,
) {
  const waitId = item.computerWait?.waitId

  if (!waitId) return undefined
  const wait = await computerWaits().findOne({
    _id: waitId,
    teamId: target.teamId,
    sessionId: target.sessionId,
    ownerUserId: target.userId,
    actorUserId,
    messageId: item.id,
    status: 'waiting',
  })

  if (!wait || !wait.item?.chat)
    throw new AppError(409, 'computer_wait_closed', 'This message no longer waits')
  if (wait.runtimeId !== target.runtimeId)
    throw new AppError(409, 'computer_wait_target_changed', 'The target computer has changed')

  return wait.item.chat
}
