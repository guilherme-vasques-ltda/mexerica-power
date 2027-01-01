// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'

import { askedAction } from './asked'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { PreviewDecision, PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { Document } from 'mongodb'
import type { PaymentMark } from '../payment-card/mark'
import type { AskedAction } from './asked'

export const APPROVAL_RETENTION_MS = 7 * 24 * 60 * 60_000
export const approvalCutoff = (now = new Date()) => new Date(now.getTime() - APPROVAL_RETENTION_MS)

export function isLateApprovalNotice(message: PendingUserMessage): boolean {
  const sender = message.metadata?.sender

  return message.source === 'app' && sender?.type === 'system' && sender.id === 'nuphos:decision'
}

export type ApprovalCard = {
  waitId: string
  toolCallId: string
  actorUserId: string
  toolName: string
  chatClosable: boolean
  askedAt: Date
  deadlineAt?: Date
  timedOutAt?: Date
  runtimeReleased?: true
  status: 'waiting' | 'timed_out' | 'finished' | 'answered' | 'answered_in_chat'
  resolvedAt?: Date
  resolutionId?: string
  messageId?: string
  /** `again`: the person allowed nothing and wants the Bot to ask once more. */
  decision?: 'allow' | 'reject' | 'again'
  delivery?: 'pending' | 'delivered' | 'failed'
  /** A yes nobody can say reached its call, or whose payment `left`: the Agent is told to check. */
  unconfirmed?: 'unknown' | 'left'
  /** How often it was asked for in plain words, and since when one is on its way; never the words. */
  explain?: { asked?: number; pendingAt?: Date }
  /** What it asked, with keys masked: kept only while it is expired and not yet answered. */
  action?: AskedAction
  /** The payment a yes lets out, and when it left. */
  payment?: PaymentMark
}

export type CardScope = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId'>
export type WaitAddress = Pick<PreviewWait, 'sessionId' | 'userId' | 'waitId'>

/**
 * Chats with a card that matches, for the minute sweeps. A match means the list has an entry, and
 * saying so is what lets MongoDB use the sweeps' index, which leaves out chats without a card.
 * `card` names a status: the index starts with it.
 */
export const chatsWithCard = (card: Document) => ({
  'approvalCards.0': { $exists: true },
  approvalCards: { $elemMatch: card },
})

const waitingCard = (wait: WaitAddress) => ({
  waitId: wait.waitId,
  actorUserId: wait.userId,
  status: 'waiting' as const,
})

export async function registerApprovalCard(wait: PreviewWait) {
  const { approvalCard, waitId, sessionId } = wait

  if (!approvalCard) return
  const card: ApprovalCard = {
    ...approvalCard,
    waitId,
    toolCallId: wait.ref ?? waitId,
    actorUserId: wait.userId,
    askedAt: new Date(wait.createdAt),
    ...(wait.deadlineAt !== undefined && { deadlineAt: new Date(wait.deadlineAt) }),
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
  wait: WaitAddress,
  status: 'timed_out' | 'finished',
  now = new Date(),
  toolCall?: PreviewWait['toolCall'],
  receipt?: Pick<ApprovalCard, 'resolutionId' | 'decision'>,
) {
  const action =
    status === 'timed_out' ? await askedAction(toolCall).catch(() => undefined) : undefined

  await closeCard(wait, status, { ...receipt, ...(action && { action }) }, now)
}

/** Only a card still waiting closes, so of two that close it at once one finds it closed. */
export const closeCard = (
  wait: WaitAddress,
  status: 'timed_out' | 'finished',
  more: Pick<ApprovalCard, 'resolutionId' | 'decision' | 'action'>,
  now = new Date(),
) =>
  agentConversations().updateOne(
    { sessionId: wait.sessionId, approvalCards: { $elemMatch: waitingCard(wait) } },
    {
      $set: {
        'approvalCards.$.status': status,
        'approvalCards.$.resolvedAt': now,
        ...(status === 'timed_out' && { 'approvalCards.$.timedOutAt': now }),
        ...Object.fromEntries(
          Object.entries(more).map(([key, value]) => [`approvalCards.$.${key}`, value]),
        ),
      },
    },
  )

export async function persistApprovalDecision(
  wait: WaitAddress,
  decision: PreviewDecision,
  toolCall?: PreviewWait['toolCall'],
) {
  const { reason, messageId, resolutionId, decision: choice } = decision.payload

  if (reason === 'superseded_by_user_message' && typeof messageId === 'string')
    await finishApprovalInChat(wait, messageId)
  else
    await finishApprovalWait(
      wait,
      decision.timedOut ? 'timed_out' : 'finished',
      new Date(),
      toolCall,
      decision.timedOut
        ? undefined
        : {
            ...(typeof resolutionId === 'string' && { resolutionId }),
            decision: choice === 'approved' ? 'allow' : 'reject',
          },
    )
}

export async function markApprovalRuntimeReleased(wait: WaitAddress) {
  await agentConversations().updateOne(
    {
      sessionId: wait.sessionId,
      approvalCards: {
        $elemMatch: { waitId: wait.waitId, actorUserId: wait.userId, status: { $ne: 'waiting' } },
      },
    },
    { $set: { 'approvalCards.$.runtimeReleased': true } },
  )
}

export async function markLateApprovalDelivery(
  scope: CardScope,
  messageId: string,
  delivery: 'delivered' | 'failed',
) {
  const result = await agentConversations().updateOne(
    {
      ...scope,
      approvalCards: {
        $elemMatch: { messageId, status: 'answered', delivery: { $in: ['pending', delivery] } },
      },
    },
    { $set: { 'approvalCards.$.delivery': delivery } },
  )

  return result.matchedCount > 0
}

/** Its person was told it did not arrive: a copy a sweep queued meanwhile must not run after all. */
export async function lateAnswerGaveUp(scope: CardScope, messageId: string): Promise<boolean> {
  return Boolean(
    await agentConversations().findOne(
      { ...scope, approvalCards: { $elemMatch: { messageId, delivery: 'failed' } } },
      { projection: { _id: 1 } },
    ),
  )
}

export async function wasApprovalTimedOut(wait: WaitAddress) {
  return Boolean(
    await agentConversations().findOne(
      {
        sessionId: wait.sessionId,
        approvalCards: {
          $elemMatch: {
            ...waitingCard(wait),
            status: { $in: ['timed_out', 'answered', 'answered_in_chat'] },
            $or: [
              { timedOutAt: { $exists: true } },
              { status: { $in: ['timed_out', 'answered'] } },
            ],
          },
        },
      },
      { projection: { _id: 1 } },
    ),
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
      $unset: { 'approvalCards.$[card].action': '' },
    },
    { arrayFilters: [{ 'card.status': { $in: ['waiting', 'timed_out'] } }] },
  )
}

export async function pruneClosedApprovalCards(now = new Date()) {
  const cutoff = approvalCutoff(now)
  const expired = { status: 'timed_out', resolvedAt: { $lte: cutoff } }

  await agentConversations().updateMany(
    chatsWithCard(expired),
    {
      $set: {
        'approvalCards.$[card].status': 'finished',
        'approvalCards.$[card].resolvedAt': now,
      },
      $unset: { 'approvalCards.$[card].action': '' },
    },
    { arrayFilters: [{ 'card.status': expired.status, 'card.resolvedAt': expired.resolvedAt }] },
  )
  const closed = {
    status: { $in: ['finished', 'answered', 'answered_in_chat'] },
    resolvedAt: { $lte: cutoff },
    delivery: { $ne: 'pending' },
  }

  await agentConversations().updateMany(chatsWithCard(closed), { $pull: { approvalCards: closed } })
}

export async function finishApprovalInChat(
  wait: WaitAddress,
  messageId: string,
  scope?: CardScope,
  status?: 'timed_out',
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
          status: status ?? { $in: ['waiting', 'timed_out'] },
        },
      },
    },
    {
      $set: {
        'approvalCards.$.status': 'answered_in_chat',
        'approvalCards.$.resolvedAt': new Date(),
        'approvalCards.$.messageId': messageId,
      },
      $unset: { 'approvalCards.$.action': '' },
    },
  )
}

/** The person sets an expired card aside: nothing runs and the Bot is not told. */
export async function dismissTimedOutApproval(
  scope: CardScope,
  card: Pick<ApprovalCard, 'waitId' | 'actorUserId'>,
) {
  const { waitId, actorUserId } = card
  const result = await agentConversations().updateOne(
    { ...scope, approvalCards: { $elemMatch: { waitId, actorUserId, status: 'timed_out' } } },
    {
      $set: { 'approvalCards.$.status': 'finished', 'approvalCards.$.resolvedAt': new Date() },
      $unset: { 'approvalCards.$.action': '' },
    },
  )

  return result.matchedCount > 0
}
