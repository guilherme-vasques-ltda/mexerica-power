// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { dropKeptYeses } from './kept-yes'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { CardScope } from './store'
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

const scopeOf = ({ sessionId, userId, teamId }: CardScope): CardScope => ({
  sessionId,
  userId,
  teamId,
})

async function settleComposerReceipt(scope: CardScope, send: ComposerSend) {
  // A new message invalidates an earlier approval saved during a disconnect.
  // Waiting cards are still decided through their own answer paths.
  const conversation = await agentConversations().findOne(scope, {
    projection: { approvalCards: 1 },
  })

  if (conversation?.approvalCards?.some((card) => card.cut))
    await dropKeptYeses(scope.sessionId, send.actorUserId, send.acceptedAt)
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

export async function recordAcceptedComposerSend(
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
    logError('agent.decision_cards.composer_receipt_failed', error, { session_id: scope.sessionId })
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
          logError('agent.decision_cards.composer_receipt_failed', error, {
            session_id: conversation.sessionId,
          }),
        )
  const done = { done: true, acceptedAt: { $lte: new Date(now.getTime() - 7 * 24 * 60 * 60_000) } }

  await agentConversations().updateMany(chatsWithReceipt(done), {
    $pull: { composerCardReceipts: done },
  })
}

/** Recover an admission whose producer stopped before it could record the composer receipt. */
export async function recoverQueuedComposerSends(
  conversation: AgentConversation | null,
  queued: readonly PendingUserMessage[],
) {
  if (!conversation?.approvalCards?.length) return
  for (const message of queued)
    if (message.chat?.composer && message.actorUserId)
      await recordAcceptedComposerSend(conversation, {
        actorUserId: message.actorUserId,
        messageId: message.id,
        acceptedAt: new Date(message.receivedAt),
      })
}
