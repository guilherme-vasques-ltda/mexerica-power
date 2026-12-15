// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

export type ApprovalCard = {
  waitId: string
  toolCallId: string
  actorUserId: string
  toolName: string
  chatClosable: boolean
  askedAt: Date
  status: 'waiting' | 'timed_out' | 'finished' | 'answered' | 'answered_in_chat'
  resolvedAt?: Date
  resolutionId?: string
  messageId?: string
  decision?: 'allow' | 'reject'
  delivery?: 'pending' | 'delivered'
}

export type CardScope = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>

export async function registerApprovalCard(wait: PreviewWait) {
  const { approvalCard, waitId, sessionId } = wait

  if (!approvalCard) return
  const card: ApprovalCard = {
    ...approvalCard,
    waitId,
    toolCallId: wait.ref ?? waitId,
    actorUserId: wait.userId,
    askedAt: new Date(wait.createdAt),
    status: 'waiting',
  }

  const owner = await agentConversations().findOneAndUpdate(
    { sessionId, 'approvalCards.waitId': { $ne: waitId } },
    { $push: { approvalCards: card } },
    { projection: { userId: 1 } },
  )

  if (owner) return owner.userId
  const existing = await agentConversations().findOne(
    { sessionId, 'approvalCards.waitId': waitId },
    { projection: { 'approvalCards.$': 1 } },
  )

  if (existing?.approvalCards?.[0]?.status && existing.approvalCards[0].status !== 'waiting')
    throw new Error('Approval card has already ended')
}

export async function finishApprovalWait(
  wait: Pick<PreviewWait, 'sessionId' | 'userId' | 'waitId'>,
  status: 'timed_out' | 'finished',
) {
  await agentConversations().updateOne(
    {
      sessionId: wait.sessionId,
      approvalCards: {
        $elemMatch: { waitId: wait.waitId, actorUserId: wait.userId, status: 'waiting' },
      },
    },
    { $set: { 'approvalCards.$.status': status, 'approvalCards.$.resolvedAt': new Date() } },
  )
}

export async function cancelApprovalWaits(scope: CardScope) {
  await agentConversations().updateOne(
    { ...scope, 'approvalCards.status': { $in: ['waiting', 'timed_out'] } },
    {
      $set: {
        'approvalCards.$[card].status': 'finished',
        'approvalCards.$[card].resolvedAt': new Date(),
      },
    },
    { arrayFilters: [{ 'card.status': { $in: ['waiting', 'timed_out'] } }] },
  )
}

export async function pruneClosedApprovalCards(now = new Date()) {
  const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60_000)
  const closed = {
    status: { $in: ['finished', 'answered', 'answered_in_chat'] },
    resolvedAt: { $lte: cutoff },
    delivery: { $ne: 'pending' },
  }

  await agentConversations().updateMany(
    { approvalCards: { $elemMatch: closed } },
    { $pull: { approvalCards: closed } },
  )
}

export async function finishApprovalInChat(
  wait: Pick<PreviewWait, 'sessionId' | 'userId' | 'waitId'>,
  messageId: string,
  scope?: CardScope,
) {
  await agentConversations().updateOne(
    {
      ...scope,
      sessionId: wait.sessionId,
      approvalCards: {
        $elemMatch: {
          waitId: wait.waitId,
          actorUserId: wait.userId,
          chatClosable: true,
          status: { $in: ['waiting', 'timed_out'] },
        },
      },
    },
    {
      $set: {
        'approvalCards.$.status': 'answered_in_chat',
        'approvalCards.$.resolvedAt': new Date(),
        'approvalCards.$.messageId': messageId,
      },
    },
  )
}
