// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { agentMessages } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { sessionReleased } from '@/lib/agent/session-released'
import { getTeamMembership } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { withAskedBy } from '@/mexerica/own-request/mark'

import { agentConversations } from '@/lib/agent/db/shared'

import { approvalCutoff, chatsWithCard, markLateApprovalDelivery } from './store'

import type { ApprovalCard, CardScope } from './store'
import type { AgentConversation } from '@/lib/agent/db'

type Answer = {
  actorUserId: string
  toolCallId: string
  waitId?: string
  choice: NonNullable<ApprovalCard['decision']>
  resolutionId?: string
}

const scopeOf = ({ sessionId, teamId, userId }: AgentConversation): CardScope => ({
  sessionId,
  teamId,
  userId,
})

/** The late approval records intent and a notice together. It never writes to the runtime wait. */
export async function answerLateApproval(conversation: AgentConversation, answer: Answer) {
  const scope = scopeOf(conversation)
  const { actorUserId, toolCallId, waitId, choice } = answer
  const match = { actorUserId, toolCallId, ...(waitId && { waitId }) }
  const resolutionId = answer.resolutionId ?? randomUUID()
  const messageId = randomUUID()
  const updated = await agentConversations().findOneAndUpdate(
    {
      ...scope,
      approvalCards: {
        $elemMatch: { ...match, status: 'timed_out', resolvedAt: { $gt: approvalCutoff() } },
      },
    },
    {
      $set: {
        'approvalCards.$.status': 'answered',
        'approvalCards.$.decision': choice,
        'approvalCards.$.resolutionId': resolutionId,
        'approvalCards.$.messageId': messageId,
        'approvalCards.$.resolvedAt': new Date(),
        'approvalCards.$.delivery': 'pending',
      },
      $unset: { 'approvalCards.$.action': '' },
    },
    { returnDocument: 'after', projection: { approvalCards: 1 } },
  )
  const saved =
    updated ?? (await agentConversations().findOne(scope, { projection: { approvalCards: 1 } }))
  const card = saved?.approvalCards?.find(
    (row) =>
      row.actorUserId === actorUserId &&
      row.toolCallId === toolCallId &&
      (!waitId || row.waitId === waitId) &&
      row.resolutionId === resolutionId &&
      row.decision === choice &&
      row.status === 'answered',
  )

  if (!card) return null
  let delivery = card.delivery ?? 'pending'

  if (delivery === 'pending')
    delivery = await deliverLateAnswer(conversation, card).catch((error: unknown) => {
      logError('agent.decision_cards.late_delivery_failed', error, { session_id: scope.sessionId })

      return 'pending'
    })

  return {
    ok: true as const,
    resolved: true,
    late: true,
    status: 'answered' as const,
    resolutionId,
    delivery,
  }
}

async function deliverLateAnswer(conversation: AgentConversation, card: ApprovalCard) {
  const { sessionId, userId } = conversation
  const { actorUserId, messageId, toolCallId, toolName, decision } = card
  const scope = scopeOf(conversation)

  if (!messageId) {
    await agentConversations().updateOne(
      { ...scope, approvalCards: { $elemMatch: { waitId: card.waitId, delivery: 'pending' } } },
      { $set: { 'approvalCards.$.delivery': 'failed' } },
    )

    return 'failed'
  }
  if (await agentMessages().findOne({ sessionId, userId, messageId }, { projection: { _id: 1 } })) {
    await markLateApprovalDelivery(scope, messageId, 'delivered')

    return 'delivered'
  }
  if (
    !conversation.teamId ||
    !(await getTeamMembership(actorUserId, conversation.teamId)) ||
    !(await canReplyIn(conversation, actorUserId)) ||
    (card.resolvedAt && card.resolvedAt <= approvalCutoff())
  ) {
    await markLateApprovalDelivery(scope, messageId, 'failed')

    return 'failed'
  }
  const metadata = withAskedBy(systemSender('nuphos:decision', 'Nuphos'), actorUserId)
  const which = `approval card ${JSON.stringify(toolCallId)} for ${JSON.stringify(toolName)}`
  const text = (
    decision === 'again'
      ? [
          `The person asked to see ${which} again. They allowed nothing, and the original operation stopped without running.`,
          'If it is still needed, say in one plain sentence what you want to do and where, then try it again under current policy and wait for a fresh approval. If it is no longer needed, say so.',
        ]
      : [
          `The person’s answer to ${which} came after its deadline: ${decision === 'allow' ? 'allow' : 'reject'}.`,
          'The original operation stopped without running. Treat this as the person’s intent only. Any new attempt must follow current policy and request fresh approval if required.',
        ]
  ).join(' ')
  const accepted = await enqueuePendingUserMessage(userId, sessionId, {
    ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId, metadata }),
    id: messageId,
    chat: {
      streamId: messageId,
      locale: conversation.metadata?.locale ?? 'en-US',
      localTools: false,
      message: { id: messageId, role: 'user', metadata, parts: [{ type: 'text', text }] },
    },
  })

  if (accepted) sessionReleased(userId, sessionId, false)

  return 'pending'
}

/** A Mongo outbox keeps the same message id until the normal queue writes it to the transcript. */
export async function sweepLateAnswers() {
  // Only an answered card has a delivery, and it never leaves that status.
  const cursor = agentConversations().find(
    chatsWithCard({ status: 'answered', delivery: 'pending' }),
  )

  for await (const conversation of cursor)
    for (const card of conversation.approvalCards ?? [])
      if (card.delivery === 'pending')
        await deliverLateAnswer(conversation, card).catch((error: unknown) =>
          logError('agent.decision_cards.late_delivery_failed', error, {
            session_id: conversation.sessionId,
          }),
        )
}
