// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { closeInputRequest } from '@/lib/agent/db/closed-input-requests'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  resolvePreviewDecision,
  takePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { logError } from '@/lib/observability'

import { isCloudCard } from '../cloud-work/ending-card'
import { OWN_CARD_FIELDS } from '../question-explain/record'

import { dropKeptYeses } from './kept-yes'
import { finishApprovalInChat } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { CardScope } from './store'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { UIMessage } from 'ai'
import type { Document } from 'mongodb'

export type ComposerSend = { actorUserId: string; messageId: string; acceptedAt: Date }

export function hasComposerText(message: UIMessage | undefined): message is UIMessage {
  return (
    message?.role === 'user' &&
    typeof message.id === 'string' &&
    Boolean(message.id) &&
    Array.isArray(message.parts) &&
    message.parts.some(
      (part) =>
        part?.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0,
    )
  )
}

const plainQuestion = {
  status: 'open' as InputRequest['status'],
  ...Object.fromEntries(OWN_CARD_FIELDS.map((field) => [field, { $exists: false }])),
}

const scopeOf = ({ sessionId, userId, teamId }: CardScope): CardScope => ({
  sessionId,
  userId,
  teamId,
})

export async function resolveOpenCardsFromChat(
  scope: CardScope,
  send: ComposerSend,
): Promise<void> {
  const questionMatch = {
    ...plainQuestion,
    category: {
      $in:
        send.actorUserId === scope.userId
          ? ['preference', 'integration', 'approval', 'risk_tradeoff']
          : ['preference', 'integration'],
    },
    askedAt: { $lte: send.acceptedAt },
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: send.acceptedAt } }],
  }
  const conversation = await agentConversations().findOne(scope, {
    projection: { inputRequests: 1, approvalCards: 1 },
  })

  for (const { id } of (conversation?.inputRequests ?? []).filter((card) => !isCloudCard(card)))
    await closeInputRequest(
      { ...scope, inputRequests: { $elemMatch: { ...questionMatch, id } } },
      id,
      'answered_in_chat',
      undefined,
      send.messageId,
    )

  if (conversation?.approvalCards?.some((card) => card.cut))
    await dropKeptYeses(scope.sessionId, send.actorUserId, send.acceptedAt)
  for (const card of conversation?.approvalCards ?? []) {
    if (
      !card.chatClosable ||
      card.actorUserId !== send.actorUserId ||
      card.askedAt > send.acceptedAt
    )
      continue
    const address = { sessionId: scope.sessionId, userId: card.actorUserId, waitId: card.waitId }

    if (card.status === 'waiting') {
      const won = await resolvePreviewDecision({
        ...address,
        payload: {
          decision: 'rejected',
          reason: 'superseded_by_user_message',
          messageId: send.messageId,
        },
      }).catch(() => false)

      if (!won) {
        const decision = await takePreviewDecision(
          address.userId,
          address.sessionId,
          address.waitId,
        )

        if (decision?.payload.messageId !== send.messageId) {
          // The waiter may already have removed the native timeout marker.
          await finishApprovalInChat(address, send.messageId, scope, 'timed_out')
          continue
        }
      }
    } else if (card.status !== 'timed_out') continue
    await finishApprovalInChat(address, send.messageId, scope)
  }
}

async function settleComposerReceipt(scope: CardScope, send: ComposerSend) {
  await resolveOpenCardsFromChat(scope, send)
  await agentConversations().updateOne(
    {
      ...scope,
      composerCardReceipts: {
        $elemMatch: { messageId: send.messageId, actorUserId: send.actorUserId },
      },
    },
    { $set: { 'composerCardReceipts.$.done': true } },
  )
}

export async function closeCardsForAcceptedSend(
  conversation: AgentConversation,
  send: ComposerSend,
) {
  const scope = scopeOf(conversation)
  const key = { messageId: send.messageId, actorUserId: send.actorUserId }

  // The message is already admitted. Use its first acceptance time on every retry.
  try {
    const inserted = await agentConversations().updateOne(
      { ...scope, composerCardReceipts: { $not: { $elemMatch: key } } },
      { $push: { composerCardReceipts: send } },
    )

    if (inserted.modifiedCount) await settleComposerReceipt(scope, send)
  } catch (error) {
    logError('agent.decision_cards.chat_close_failed', error, { session_id: scope.sessionId })
  }
}

/** As `chatsWithCard`: the list has an entry, so MongoDB can use the receipts' index. */
const chatsWithReceipt = (receipt: Document) => ({
  'composerCardReceipts.0': { $exists: true },
  composerCardReceipts: { $elemMatch: receipt },
})

export async function sweepComposerReceipts(now = new Date()) {
  const pending = { done: { $exists: false } }
  const cursor = agentConversations().find(chatsWithReceipt(pending))

  for await (const conversation of cursor)
    for (const send of conversation.composerCardReceipts ?? [])
      if (!send.done)
        await settleComposerReceipt(scopeOf(conversation), send).catch((error: unknown) =>
          logError('agent.decision_cards.chat_close_failed', error, {
            session_id: conversation.sessionId,
          }),
        )
  const done = { done: true, acceptedAt: { $lte: new Date(now.getTime() - 7 * 24 * 60 * 60_000) } }

  await agentConversations().updateMany(chatsWithReceipt(done), {
    $pull: { composerCardReceipts: done },
  })
}

/** Recover an admission whose producer stopped before it could record the card receipt. */
export async function recoverQueuedCardReplies(
  conversation: AgentConversation | null,
  queued: readonly PendingUserMessage[],
) {
  if (!conversation || !(conversation.inputRequests?.length || conversation.approvalCards?.length))
    return
  for (const message of queued)
    if (message.chat?.composer && message.actorUserId)
      await closeCardsForAcceptedSend(conversation, {
        actorUserId: message.actorUserId,
        messageId: message.id,
        acceptedAt: new Date(message.receivedAt),
      })
}
