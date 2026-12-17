import { getConversationBySessionId } from '@/lib/agent/db'
import { canReplyIn, usableConversationComputer } from '@/lib/agent/devices/conversation-computer'
import { queueHead, runnableQueueWithEpochs } from '@/lib/agent/pending-queue'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import {
  beginComputerWaitDispatch,
  findComputerWait,
  revertUnsentDispatch,
  settleComputerWait,
} from './transitions'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export type ComputerWaitDelivery = { id: string; expiresAtMs: number }
export const COMPUTER_WAIT_EXPIRED_RPC = -32036

const sameEpochs = (a: Map<string, number>, b: Map<string, number>) =>
  a.size === b.size && [...a.entries()].every(([id, epoch]) => b.get(id) === epoch)

async function releaseUnconfirmedClaim(waitId: string, deliveryId: string) {
  const at = new Date()

  if (!(await revertUnsentDispatch(waitId, deliveryId, at))) {
    await settleComputerWait(waitId, 'expired', 'computer_wait_deadline', at, deliveryId)
  }
}

async function verifyHeadAfterClaim(
  ownerUserId: string,
  sessionId: string,
  waitId: string,
  deliveryId: string,
  expectedEpochs: Map<string, number>,
): Promise<void> {
  let after: Awaited<ReturnType<typeof runnableQueueWithEpochs>>

  try {
    after = await runnableQueueWithEpochs(ownerUserId, sessionId, waitId)
  } catch (error) {
    await releaseUnconfirmedClaim(waitId, deliveryId)
    throw error
  }
  const stillHead =
    after.epochs !== null &&
    sameEpochs(expectedEpochs, after.epochs) &&
    queueHead(after.queue, ownerUserId)[0]?.computerWait?.waitId === waitId

  if (stillHead) return
  await releaseUnconfirmedClaim(waitId, deliveryId)
  if (after.epochs === null)
    throw new AppError(503, 'computer_wait_storage_unavailable', 'Computer waits are unavailable')
  throw new AppError(409, 'computer_wait_closed', 'This message is no longer next in the queue')
}

/** Check again after preparing the prompt. Cancellation remains possible until this update. */
export async function authorizeComputerWaitPrompt(
  item: PendingUserMessage,
  target: {
    sessionId: string
    ownerUserId: string
    teamId: string
    actorUserId: string
    runtimeId?: string
  },
): Promise<ComputerWaitDelivery> {
  const waitId = item.computerWait!.waitId
  const wait = await findComputerWait(waitId)
  const { sessionId, ownerUserId, teamId, actorUserId, runtimeId } = target

  if (
    !wait ||
    wait.status !== 'waiting' ||
    wait.sessionId !== sessionId ||
    wait.ownerUserId !== ownerUserId ||
    wait.teamId !== teamId ||
    wait.actorUserId !== actorUserId ||
    wait.messageId !== item.id
  )
    throw new AppError(409, 'computer_wait_closed', 'This message no longer waits')
  const conversation = await getConversationBySessionId(sessionId)

  if (
    !conversation ||
    conversation.userId !== ownerUserId ||
    conversation.teamId !== teamId ||
    wait.runtimeId !== runtimeId ||
    conversation.runtimeId !== runtimeId
  )
    throw new AppError(409, 'computer_wait_target_changed', 'The target computer has changed')
  if (
    !(await getTeamMembership(actorUserId, teamId)) ||
    !(await canReplyIn(conversation, actorUserId)) ||
    !(await usableConversationComputer(conversation, actorUserId))
  )
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const { queue, epochs } = await runnableQueueWithEpochs(ownerUserId, sessionId)

  if (epochs === null)
    throw new AppError(503, 'computer_wait_storage_unavailable', 'Computer waits are unavailable')
  const head = queueHead(queue, ownerUserId)[0]

  if (head?.computerWait?.waitId !== waitId)
    throw new AppError(409, 'computer_wait_closed', 'This message is no longer next in the queue')
  const now = new Date()
  const claimed = await beginComputerWaitDispatch(waitId, now)

  if (!claimed) {
    await settleComputerWait(waitId, 'expired', 'computer_wait_deadline', now)
    throw new AppError(409, 'computer_wait_closed', 'This message no longer waits')
  }
  await verifyHeadAfterClaim(ownerUserId, sessionId, waitId, claimed.deliveryId!, epochs)

  return { id: claimed.deliveryId!, expiresAtMs: claimed.expiresAt.getTime() }
}
