import { getConversationBySessionId } from '@/lib/agent/db'
import { getTeamMembership } from '@/lib/identity'
import { getNuphosUserById } from '@/lib/identity/auth'

import { leavingAmong } from '../composio-team-connections'
import { externalLinks, privateAppTask } from '../internal-audience'

import { chatReceipts, finishReceiptedDelivery, startReceiptedDelivery } from './acceptance'

import type { ReceiptScope } from './acceptance'

export async function canDeliverReceipt(scope: ReceiptScope) {
  if (scope.ownerUserId !== scope.actorUserId) return false
  const [conversation, actor, membership, leaving, links] = await Promise.all([
    getConversationBySessionId(scope.sessionId),
    getNuphosUserById(scope.actorUserId),
    getTeamMembership(scope.actorUserId, scope.teamId),
    leavingAmong([scope.actorUserId]),
    externalLinks([scope.sessionId]),
  ])

  return Boolean(
    actor &&
    membership &&
    leaving.size === 0 &&
    conversation &&
    privateAppTask(conversation, { ...scope, userId: scope.actorUserId }, links),
  )
}

type ReceiptRuntimeJob = ReceiptScope & { messageId: string; runId: string }

type Delivery = {
  authorize(scope: ReceiptScope): Promise<boolean>
  acquire(scope: ReceiptScope): Promise<(() => void) | null>
  launch(job: ReceiptRuntimeJob, release: () => void): Promise<void>
}

export async function reconcileChatDelivery(id: string, delivery: Delivery) {
  const receipt = await chatReceipts().findOne({ _id: id, status: 'accepted' })

  if (!receipt) return
  if (!(await delivery.authorize(receipt))) {
    await chatReceipts().updateOne(
      { _id: id, status: 'accepted' },
      { $set: { status: 'refused', updatedAt: new Date() } },
    )

    return
  }
  const release = await delivery.acquire(receipt)

  if (!release) return
  let launched = false

  try {
    const claimed = await startReceiptedDelivery(id)

    if (!claimed) return
    if (!(await delivery.authorize(claimed))) {
      await finishReceiptedDelivery(id, claimed.runId, 'refused')

      return
    }
    const { teamId, ownerUserId, actorUserId, sessionId, clientMessageId, messageId, runId } =
      claimed

    await delivery.launch(
      { teamId, ownerUserId, actorUserId, sessionId, clientMessageId, messageId, runId },
      release,
    )
    launched = true
  } finally {
    if (!launched) release()
  }
}
